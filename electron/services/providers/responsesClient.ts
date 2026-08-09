export type ResponsesFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface ResponsesRequest {
  baseUrl: string;
  apiKey: string;
  model: string;
  input: string;
  reasoningEffort?: string | null;
}

export type ResponsesClientErrorKind =
  | "invalid_request"
  | "timeout"
  | "aborted"
  | "http"
  | "rate_limit"
  | "network"
  | "response_too_large"
  | "invalid_response";

export class ResponsesClientError extends Error {
  readonly name = "ResponsesClientError";

  constructor(
    readonly kind: ResponsesClientErrorKind,
    readonly status?: number
  ) {
    super(getErrorMessage(kind, status));
  }
}

export class ResponsesClient {
  private readonly fetch: ResponsesFetch;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;

  constructor(options: {
    fetch?: ResponsesFetch;
    timeoutMs?: number;
    maxResponseBytes?: number;
  } = {}) {
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.maxResponseBytes = options.maxResponseBytes ?? 1_000_000;
  }

  async create(input: ResponsesRequest, signal?: AbortSignal): Promise<string> {
    const url = normalizeResponsesUrl(input.baseUrl);
    const model = requireText(input.model);
    const prompt = requireText(input.input);
    requireText(input.apiKey);

    if (signal?.aborted) throw new ResponsesClientError("aborted");

    const controller = new AbortController();
    let timedOut = false;
    let callerAborted = false;
    const abortFromCaller = () => {
      callerAborted = true;
      controller.abort();
    };
    signal?.addEventListener("abort", abortFromCaller, { once: true });
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      const response = await this.fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${requireText(input.apiKey)}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          input: prompt,
          ...(input.reasoningEffort?.trim()
            ? { reasoning: { effort: input.reasoningEffort.trim() } }
            : {})
        }),
        signal: controller.signal
      });
      if (!response.ok) {
        throw new ResponsesClientError(response.status === 429 ? "rate_limit" : "http", response.status);
      }

      return extractOutputText(await readBoundedResponseBody(response, this.maxResponseBytes));
    } catch (error) {
      if (error instanceof ResponsesClientError) throw error;
      if (timedOut) throw new ResponsesClientError("timeout");
      if (callerAborted || signal?.aborted) throw new ResponsesClientError("aborted");
      throw new ResponsesClientError("network");
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abortFromCaller);
    }
  }
}

export function normalizeResponsesBaseUrl(baseUrl: string): string {
  const value = requireText(baseUrl);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ResponsesClientError("invalid_request");
  }

  const isLocalHttp = url.protocol === "http:"
    && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if ((url.protocol !== "https:" && !isLocalHttp)
    || url.username
    || url.password
    || url.search
    || url.hash) {
    throw new ResponsesClientError("invalid_request");
  }

  url.pathname = url.pathname.replace(/\/+$/u, "") || "/";
  return url.toString();
}

function normalizeResponsesUrl(baseUrl: string): string {
  const url = new URL(normalizeResponsesBaseUrl(baseUrl));
  const pathname = url.pathname.replace(/\/+$/u, "");
  url.pathname = pathname.endsWith("/responses") ? pathname : `${pathname}/responses`;
  return url.toString();
}

function requireText(value: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new ResponsesClientError("invalid_request");
  }
  return value.trim();
}

async function readBoundedResponseBody(response: Response, maxBytes: number): Promise<string> {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new ResponsesClientError("invalid_request");
  }
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new ResponsesClientError("response_too_large");
  }

  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new ResponsesClientError("response_too_large");
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new ResponsesClientError("response_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    throw new ResponsesClientError("invalid_response");
  }
}

function extractOutputText(body: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new ResponsesClientError("invalid_response");
  }
  if (!isRecord(parsed)) throw new ResponsesClientError("invalid_response");

  if (typeof parsed.output_text === "string" && parsed.output_text.trim()) {
    return parsed.output_text.trim();
  }

  const contentText = Array.isArray(parsed.output)
    ? parsed.output.flatMap((item) => isRecord(item) && Array.isArray(item.content)
      ? item.content.flatMap((content) => isRecord(content)
        && content.type === "output_text"
        && typeof content.text === "string"
        && content.text.trim()
          ? [content.text.trim()]
          : [])
      : [])
    : [];
  if (contentText.length) return contentText.join("\n");

  throw new ResponsesClientError("invalid_response");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getErrorMessage(kind: ResponsesClientErrorKind, status?: number): string {
  switch (kind) {
    case "invalid_request": return "Responses 请求配置无效";
    case "timeout": return "Responses 请求超时";
    case "aborted": return "Responses 请求已取消";
    case "http": return `Responses 服务返回 HTTP ${status ?? "错误"}`;
    case "rate_limit": return "Responses 请求频率受限";
    case "network": return "Responses 网络请求失败";
    case "response_too_large": return "Responses 响应超过大小限制";
    case "invalid_response": return "Responses 响应格式无效";
  }
}
