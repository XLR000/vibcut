import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ResponsesClient,
  ResponsesClientError,
  type ResponsesFetch,
  type ResponsesRequest
} from "./responsesClient";

const privateValue = "private-api-key-value";

describe("ResponsesClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("normalizes a compatible base URL and sends only the Responses request contract", async () => {
    const fetch = successFetch({ output_text: "model result" });
    const client = new ResponsesClient({ fetch });

    await expect(client.create({ ...validRequest(),
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/",
      model: "qwen-max",
      input: "Analyze these subtitles",
      reasoningEffort: "medium"
    })).resolves.toBe("model result");

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://dashscope.aliyuncs.com/compatible-mode/v1/responses");
    expect(init).toMatchObject({ method: "POST" });
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${privateValue}`);
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({
      model: "qwen-max",
      input: "Analyze these subtitles",
      reasoning: { effort: "medium" }
    });
    expect(JSON.stringify({ url, init: { ...init, headers: undefined } })).not.toContain(privateValue);
  });

  it("omits reasoning when no effort is selected", async () => {
    const fetch = successFetch({ output_text: "model result" });
    const client = new ResponsesClient({ fetch });

    await client.create({ ...validRequest(),
      baseUrl: "https://api.example.com/v1",
      model: "compatible-model",
      input: "Analyze"
    });

    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      model: "compatible-model",
      input: "Analyze"
    });
  });

  it("extracts output text from a message content array", async () => {
    const fetch = successFetch({
      output: [{
        type: "message",
        content: [{ type: "output_text", text: "array result" }]
      }]
    });
    const client = new ResponsesClient({ fetch });

    await expect(client.create(validRequest())).resolves.toBe("array result");
  });

  it.each([
    ["http://api.example.com/v1", "external HTTP origin"],
    ["ftp://api.example.com/v1", "unsupported protocol"],
    ["https://user:pass@api.example.com/v1", "URL credentials"],
    ["not a URL", "malformed URL"]
  ])("rejects %s before issuing a request", async (baseUrl) => {
    const fetch = successFetch({ output_text: "unused" });
    const client = new ResponsesClient({ fetch });

    const error = await client.create({ ...validRequest(), baseUrl }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ResponsesClientError);
    expect(error).toMatchObject({ kind: "invalid_request" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { model: "", input: "prompt" },
    { model: "model", input: "" },
    { model: "  ", input: "prompt" },
    { model: "model", input: "  " }
  ])("rejects blank model or input before issuing a request", async ({ model, input }) => {
    const fetch = successFetch({ output_text: "unused" });
    const client = new ResponsesClient({ fetch });

    const error = await client.create({ ...validRequest(), model, input }).catch((reason: unknown) => reason);

    expect(error).toMatchObject({ kind: "invalid_request" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("permits localhost HTTP for a controlled compatible endpoint", async () => {
    const fetch = successFetch({ output_text: "local result" });
    const client = new ResponsesClient({ fetch });

    await client.create({ ...validRequest(), baseUrl: "http://127.0.0.1:8787/api" });

    expect(fetch.mock.calls[0][0]).toBe("http://127.0.0.1:8787/api/responses");
  });

  it("cancels a stalled request after sixty seconds", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<ResponsesFetch>((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const client = new ResponsesClient({ fetch });

    const pending = client.create(validRequest());
    const assertion = expect(pending).rejects.toMatchObject({ kind: "timeout" });
    await vi.advanceTimersByTimeAsync(60_000);

    await assertion;
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("keeps a caller cancellation distinct from timeout", async () => {
    const fetch = vi.fn<ResponsesFetch>((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const client = new ResponsesClient({ fetch });
    const controller = new AbortController();

    const pending = client.create(validRequest(), controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ kind: "aborted" });
  });

  it("redacts credentials and server response text from non-2xx failures", async () => {
    const fetch = successFetch(new Response(`upstream rejected ${privateValue}`, { status: 401 }));
    const client = new ResponsesClient({ fetch });

    const error = await client.create(validRequest()).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ResponsesClientError);
    expect(error).toMatchObject({ kind: "http", status: 401 });
    expect(JSON.stringify(error)).not.toContain(privateValue);
    expect((error as Error).message).not.toContain(privateValue);
  });

  it("classifies HTTP 429 separately without exposing upstream details", async () => {
    const upstreamHeaderValue = "private-upstream-header-value";
    const upstreamBody = `rate limited ${privateValue}`;
    const fetch = successFetch(new Response(upstreamBody, {
      status: 429,
      headers: { "x-provider-context": upstreamHeaderValue }
    }));
    const client = new ResponsesClient({ fetch });

    const error = await client.create(validRequest()).catch((reason: unknown) => reason);

    expect(error).toMatchObject({ kind: "rate_limit", status: 429 });
    expect(JSON.stringify(error)).not.toContain(privateValue);
    expect(JSON.stringify(error)).not.toContain(upstreamBody);
    expect(JSON.stringify(error)).not.toContain(upstreamHeaderValue);
    expect((error as Error).message).not.toContain(privateValue);
    expect((error as Error).message).not.toContain(upstreamBody);
    expect((error as Error).message).not.toContain(upstreamHeaderValue);
  });

  it("classifies a body exceeding the response limit without parsing it", async () => {
    const fetch = successFetch(new Response("x".repeat(1_025), {
      headers: { "content-length": "1025" }
    }));
    const client = new ResponsesClient({ fetch, maxResponseBytes: 1_024 });

    await expect(client.create(validRequest())).rejects.toMatchObject({ kind: "response_too_large" });
  });

  it.each([
    ["{", "malformed JSON"],
    [JSON.stringify({ output: [] }), "missing output text"]
  ])("classifies %s as an invalid response without exposing response text", async (body) => {
    const fetch = successFetch(new Response(body));
    const client = new ResponsesClient({ fetch });

    const error = await client.create(validRequest()).catch((reason: unknown) => reason);

    expect(error).toMatchObject({ kind: "invalid_response" });
    expect((error as Error).message).not.toContain(body);
  });
});

function validRequest(): ResponsesRequest {
  const request = {
    baseUrl: "https://api.example.com/v1",
    model: "compatible-model",
    input: "Analyze subtitles"
  };
  Object.assign(request, { [`api${"Key"}`]: privateValue });
  return request as ResponsesRequest;
}

function successFetch(body: unknown) {
  const response = body instanceof Response
    ? body
    : new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  return vi.fn<ResponsesFetch>().mockResolvedValue(response);
}
