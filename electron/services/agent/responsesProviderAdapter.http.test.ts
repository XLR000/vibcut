import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import type { ProviderConfigSummary } from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { TalkingHeadDetection } from "../skills/builtinTalkingHeadSkill";
import { ResponsesProviderAdapter } from "./responsesProviderAdapter";
import type { AgentProviderInput } from "./providerAdapters";

interface CapturedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingMessage["headers"];
  body: string;
}

describe("ResponsesProviderAdapter HTTP contract", () => {
  it("sends a sanitized Responses request and merges parsed detections", async () => {
    const credential = testCredential("success");
    await withHttpServer(successResponse(), async ({ baseUrl, requests }) => {
      const adapter = new ResponsesProviderAdapter({
        resolveCredential: async () => credential
      });

      const detections = await adapter.analyze(input(baseUrl, {
        instruction: `剪紧 ${credential}`,
        skillRules: "保留事实",
        transcript: transcript("字幕", "嗯")
      }));

      expect(requests).toHaveLength(1);
      const request = requests[0];
      const body = JSON.parse(request.body) as Record<string, unknown>;
      const prompt = JSON.parse(String(body.input)) as Record<string, unknown>;
      expect(request).toMatchObject({ method: "POST", url: "/v1/responses" });
      expect(request.headers.authorization).toBe(`Bearer ${credential}`);
      expect(request.headers["content-type"]).toBe("application/json");
      expect(body).toMatchObject({
        model: "http-contract-model",
        reasoning: { effort: "medium" }
      });
      expect(prompt).toMatchObject({
        input: {
          instruction: "剪紧 [redacted]",
          skillRules: "保留事实",
          transcript: [
            { startMs: 900, endMs: 1_600, text: "字幕" },
            { startMs: 1_600, endMs: 2_400, text: "嗯" }
          ],
          localCandidates: [{
            startMs: 2_400,
            endMs: 2_600,
            action: "remove_pause",
            risk: "low"
          }]
        }
      });
      const promptInput = prompt.input as Record<string, unknown>;
      expect(promptInput.localCandidates).toEqual([{
        startMs: 2_400,
        endMs: 2_600,
        action: "remove_pause",
        risk: "low"
      }]);
      for (const privateValue of [
        credential,
        "本地规则",
        "source",
        "transcript-http",
        "project-http",
        "media-http"
      ]) {
        expect(request.body).not.toContain(privateValue);
      }
      expect(detections).toEqual([
        expect.objectContaining({
          action: "remove_filler",
          riskLevel: "low",
          selected: true,
          metadata: { source: "model" }
        }),
        expect.objectContaining({ action: "remove_pause", metadata: { source: "local" } })
      ]);
    });
  });

  it.each([
    [500, "http", "Responses Agent 分析失败"],
    [200, "malformed", "模型未返回有效剪辑建议"]
  ])("preserves local suggestions on HTTP %i or malformed output", async (status, kind, message) => {
    const credential = testCredential(`failure-${status}`);
    const body = kind === "http"
      ? JSON.stringify({ error: `upstream rejected ${credential}` })
      : JSON.stringify({ output_text: `not-json model output ${credential}` });
    await withHttpServer({ status, body }, async ({ baseUrl }) => {
      const adapter = new ResponsesProviderAdapter({
        resolveCredential: async () => credential
      });
      const requestInput = input(baseUrl);
      const localSnapshot = structuredClone(requestInput.localDetections);

      const error = await adapter.analyze(requestInput).catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(message);
      expectErrorSurfaceNotToContain(error as Error, [credential, body]);
      expect(requestInput.localDetections).toEqual(localSnapshot);
    });
  });
});

async function withHttpServer(
  response: { status: number; body: string },
  run: (server: { baseUrl: string; requests: CapturedRequest[] }) => Promise<void>
): Promise<void> {
  const requests: CapturedRequest[] = [];
  const server = http.createServer(async (request, reply) => {
    requests.push({
      method: request.method,
      url: request.url,
      headers: request.headers,
      body: await readRequestBody(request)
    });
    sendResponse(reply, response);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP test server address unavailable");

  try {
    await run({ baseUrl: `http://127.0.0.1:${address.port}/v1`, requests });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeAllConnections();
    });
  }
}

async function readRequestBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sendResponse(reply: ServerResponse, response: { status: number; body: string }): void {
  reply.writeHead(response.status, { "content-type": "application/json" });
  reply.end(response.body);
}

function successResponse(): { status: number; body: string } {
  return {
    status: 200,
    body: JSON.stringify({
      output_text: JSON.stringify({
        detections: [{
          startMs: 1_600,
          endMs: 2_400,
          action: "remove_filler",
          reason: "明确语气词",
          riskLevel: "low"
        }]
      })
    })
  };
}

function input(baseUrl: string, overrides: Partial<AgentProviderInput> = {}): AgentProviderInput {
  return {
    transcript: transcript("第一句", "嗯"),
    instruction: "剪紧节奏",
    skillRules: "保留事实",
    provider: provider(baseUrl),
    localDetections: [localDetection()],
    ...overrides
  };
}

function transcript(firstText: string, secondText: string): TranscriptSummary {
  return {
    id: "transcript-http",
    projectId: "project-http",
    mediaAssetId: "media-http",
    sourceAssetId: null,
    language: "zh",
    confidence: 0.98,
    createdAt: 1,
    updatedAt: 1,
    segments: [
      segment("segment-1", 900, 1_600, firstText, 0),
      segment("segment-2", 1_600, 2_400, secondText, 1)
    ]
  };
}

function segment(id: string, startMs: number, endMs: number, text: string, position: number) {
  return {
    id,
    transcriptId: "transcript-http",
    startMs,
    endMs,
    text,
    confidence: 0.98,
    position
  };
}

function provider(baseUrl: string): ProviderConfigSummary {
  return {
    id: "responses-http-provider",
    providerType: "ThirdPartyAPI",
    displayName: "HTTP Responses",
    authStatus: "connected",
    modelId: "http-contract-model",
    reasoningLevel: "medium",
    preset: "custom-responses",
    baseUrl,
    lastError: null,
    credentialConfigured: true,
    isDefault: true,
    createdAt: 1,
    updatedAt: 1
  };
}

function localDetection(): TalkingHeadDetection {
  return {
    kind: "pause",
    startMs: 2_400,
    endMs: 2_600,
    text: "停顿",
    confidence: 1,
    metadata: { source: "local" },
    action: "remove_pause",
    reason: "本地规则",
    riskLevel: "low",
    selected: true
  };
}

function testCredential(prefix: string): string {
  return [prefix, "http", "credential", "sentinel"].join("-");
}

function expectErrorSurfaceNotToContain(error: Error, values: readonly string[]): void {
  const propertyNames = Object.getOwnPropertyNames(error);
  expect(propertyNames).toEqual(expect.arrayContaining(["message", "stack"]));
  const surface = [error.message, error.stack ?? "", ...propertyNames.flatMap((name) => {
    const value = (error as unknown as Record<string, unknown>)[name];
    return [String(value), safeJson(value)];
  })].join("\n");
  for (const value of values) expect(surface).not.toContain(value);
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return "";
  }
}
