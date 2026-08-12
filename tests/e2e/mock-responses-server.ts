import { randomBytes } from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";

const MAX_REQUEST_BYTES = 1_000_000;
export const MOCK_MODEL_REASON = "模型识别到补充理由可删";

export interface RedactedResponsesRequest {
  method: string;
  pathname: string;
  model: string | null;
  kind: "connection" | "analysis" | "invalid";
  authorization: "[redacted]" | "missing";
  credentialInBody: boolean;
}

export interface MockResponsesServer {
  baseUrl: string;
  requestCount: () => number;
  requests: () => RedactedResponsesRequest[];
  close: () => Promise<void>;
}

export function createSyntheticCredential(): string {
  return ["vibcut", "e2e", randomBytes(24).toString("base64url")].join(".");
}

export async function startMockResponsesServer(
  expectedCredential: string
): Promise<MockResponsesServer> {
  const records: RedactedResponsesRequest[] = [];
  const server = http.createServer((request, response) => {
    void handleRequest(request, response, expectedCredential, records);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    await closeServer(server);
    throw new Error("Mock Responses server address is unavailable");
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    requestCount: () => records.length,
    requests: () => records.map((record) => ({ ...record })),
    close: () => closeServer(server)
  };
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  expectedCredential: string,
  records: RedactedResponsesRequest[]
): Promise<void> {
  try {
    const body = await readBody(request);
    const parsed = parseBody(body);
    const input = typeof parsed?.input === "string" ? parsed.input : null;
    const kind = input === "Respond with OK."
      ? "connection"
      : input
        ? "analysis"
        : "invalid";
    const authorization = request.headers.authorization;
    const credentialInBody = body.includes(expectedCredential);
    records.push({
      method: request.method ?? "UNKNOWN",
      pathname: new URL(request.url ?? "/", "http://127.0.0.1").pathname,
      model: typeof parsed?.model === "string" ? parsed.model : null,
      kind,
      authorization: authorization ? "[redacted]" : "missing",
      credentialInBody
    });

    if (request.method !== "POST" || authorization !== `Bearer ${expectedCredential}`) {
      sendJson(response, 401, { error: "unauthorized" });
      return;
    }
    if (credentialInBody || kind === "invalid") {
      sendJson(response, 400, { error: "invalid request" });
      return;
    }

    const outputText = kind === "connection"
      ? "OK"
      : JSON.stringify({
        detections: [{
          startMs: 1_600,
          endMs: 2_400,
          action: "remove_phrase",
          reason: MOCK_MODEL_REASON,
          riskLevel: "high"
        }]
      });
    sendJson(response, 200, { output_text: outputText });
  } catch {
    sendJson(response, 400, { error: "invalid request" });
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.byteLength;
    if (totalBytes > MAX_REQUEST_BYTES) throw new Error("Request is too large");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseBody(body: string): Record<string, unknown> | null {
  const parsed: unknown = JSON.parse(body);
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : null;
}

function sendJson(response: ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

async function closeServer(server: import("node:http").Server): Promise<void> {
  if (!server.listening) return;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
