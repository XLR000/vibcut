import { describe, expect, it, vi } from "vitest";
import type { ProviderConfigSummary } from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { ResponsesClient } from "../providers/responsesClient";
import type { TalkingHeadDetection } from "../skills/builtinTalkingHeadSkill";
import { ResponsesProviderAdapter } from "./responsesProviderAdapter";
import type { AgentProviderInput } from "./providerAdapters";

describe("ResponsesProviderAdapter", () => {
  it("fails closed before fetch when outbound context contains a path marker", async () => {
    const values = sensitiveValues();
    const responsesClient: Pick<ResponsesClient, "create"> = {
      create: vi.fn()
    };
    const adapter = new ResponsesProviderAdapter({
      responsesClient,
      resolveCredential: async () => values.vaultCredential
    });

    const error = await adapter.analyze(input({
      transcript: transcript(`字幕 ${values.arbitraryPosixPath} ${values.vaultCredential}`)
    })).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("模型分析上下文无法安全清洗");
    expectErrorSurfaceNotToContain(error as Error, [values.arbitraryPosixPath, values.vaultCredential]);
    expect(responsesClient.create).not.toHaveBeenCalled();
  });

  it("blocks a Chinese-adjacent POSIX path and allows legal slash controls", async () => {
    const unsafePath = "/custom-root/private file.mov";
    const responsesClient: Pick<ResponsesClient, "create"> = {
      create: vi.fn(async () => JSON.stringify({ detections: [] }))
    };
    const adapter = new ResponsesProviderAdapter({
      responsesClient,
      resolveCredential: async () => testCredential("chinese-adjacent")
    });

    const error = await adapter.analyze(input({
      transcript: transcript(`请看${unsafePath}`)
    })).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("模型分析上下文无法安全清洗");
    expectErrorSurfaceNotToContain(error as Error, [unsafePath]);
    expect(responsesClient.create).not.toHaveBeenCalled();

    await adapter.analyze(input({
      transcript: transcript("参考 https://example.com/video/path、抖音/小红书和 A/B test")
    }));
    expect(responsesClient.create).toHaveBeenCalledOnce();
  });

  it("redacts client message, stack, and business fields", async () => {
    const values = sensitiveValues();
    const responsesClient: Pick<ResponsesClient, "create"> = {
      create: vi.fn(async () => {
        throw sensitiveDependencyError(values.clientPath, values.vaultCredential);
      })
    };
    const adapter = new ResponsesProviderAdapter({
      responsesClient,
      resolveCredential: async () => values.vaultCredential
    });

    const error = await adapter.analyze(input()).catch((reason: unknown) => reason);

    expect(responsesClient.create).toHaveBeenCalledOnce();
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Responses Agent 分析失败");
    expectErrorSurfaceNotToContain(error as Error, [values.clientPath, values.vaultCredential]);
  });

  it("resolves the credential immediately before a strict Responses request", async () => {
    const credential = testCredential("responses");
    const events: string[] = [];
    let capturedPrompt = "";
    const resolveCredential = vi.fn(async () => {
      events.push("resolve");
      return credential;
    });
    const responsesClient: Pick<ResponsesClient, "create"> = {
      create: vi.fn(async (request, signal) => {
        events.push("request");
        expect(events).toEqual(["resolve", "request"]);
        expect(signal).toBe(controller.signal);
        expect(request).toMatchObject({
          baseUrl: "https://responses.example.com/v1",
          model: "example-model",
          reasoningEffort: "medium"
        });
        expect(request.apiKey).toBe(credential);
        capturedPrompt = request.input;
        return JSON.stringify({
          detections: [{
            startMs: 1_000,
            endMs: 1_500,
            action: "remove_phrase",
            reason: `upstream echoed ${credential}`,
            riskLevel: "medium"
          }]
        });
      })
    };
    const controller = new AbortController();
    const adapter = new ResponsesProviderAdapter({ responsesClient, resolveCredential });

    const detections = await adapter.analyze(input({
      instruction: `保留重点，删除重复 ${credential}`,
      signal: controller.signal
    }));

    expect(resolveCredential).toHaveBeenCalledWith("responses-provider");
    expect(JSON.parse(capturedPrompt)).toMatchObject({
      task: expect.stringContaining("JSON"),
      input: {
        instruction: "保留重点，删除重复 [redacted]",
        transcript: [
          { startMs: 900, endMs: 1_600, text: "第一句重点" },
          { startMs: 1_600, endMs: 2_400, text: "第二句重复" }
        ]
      }
    });
    expect(capturedPrompt).not.toContain(credential);
    expect(capturedPrompt).not.toContain("/private/video.mov");
    expect(JSON.stringify(detections)).not.toContain(credential);
    expect(detections).toEqual([
      expect.objectContaining({
        action: "remove_phrase",
        reason: "upstream echoed [redacted]",
        metadata: { source: "model" }
      }),
      expect.objectContaining({ action: "remove_pause", metadata: { source: "local" } })
    ]);
  });

  it("redacts credential resolver and API failures without mutating local suggestions", async () => {
    const credential = testCredential("failure");
    const localDetections = [localDetection()];
    const snapshot = structuredClone(localDetections);
    const responsesClient: Pick<ResponsesClient, "create"> = {
      create: vi.fn(async () => {
        throw new Error(`Authorization: Bearer ${credential}`);
      })
    };
    const adapter = new ResponsesProviderAdapter({
      responsesClient,
      resolveCredential: async () => credential
    });

    const error = await adapter.analyze(input({ localDetections })).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Responses Agent 分析失败");
    expectErrorSurfaceNotToContain(error as Error, [credential]);
    expect(localDetections).toEqual(snapshot);
  });

  it("preserves cancellation while keeping the credential out of the error", async () => {
    const controller = new AbortController();
    const responsesClient: Pick<ResponsesClient, "create"> = {
      create: vi.fn((_request, signal) => new Promise<string>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("request aborted")), { once: true });
      }))
    };
    const adapter = new ResponsesProviderAdapter({
      responsesClient,
      resolveCredential: async () => "cancelled-key-sentinel"
    });
    const operation = adapter.analyze(input({ signal: controller.signal }));

    controller.abort();

    await expect(operation).rejects.toThrow("Agent 分析已取消");
  });
});

function input(overrides: Partial<AgentProviderInput> = {}): AgentProviderInput {
  return {
    transcript: transcript(),
    instruction: "保留重点，删除重复",
    skillRules: "",
    provider: provider(),
    localDetections: [localDetection()],
    ...overrides
  };
}

function transcript(firstText = "第一句重点"): TranscriptSummary {
  return {
    id: "transcript-private",
    projectId: "project-private",
    mediaAssetId: "media-private",
    sourceAssetId: "/private/video.mov",
    language: "zh",
    confidence: 0.98,
    createdAt: 1,
    updatedAt: 1,
    segments: [
      segment("segment-1", 900, 1_600, firstText, 0),
      segment("segment-2", 1_600, 2_400, "第二句重复", 1)
    ]
  };
}

function segment(id: string, startMs: number, endMs: number, text: string, position: number) {
  return {
    id,
    transcriptId: "transcript-private",
    startMs,
    endMs,
    text,
    confidence: 0.98,
    position
  };
}

function provider(): ProviderConfigSummary {
  return {
    id: "responses-provider",
    providerType: "ThirdPartyAPI",
    displayName: "第三方 API",
    authStatus: "connected",
    modelId: "example-model",
    reasoningLevel: "medium",
    preset: "custom-responses",
    baseUrl: "https://responses.example.com/v1",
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
  return [prefix, "credential", "sentinel"].join("-");
}

function sensitiveValues() {
  const vaultCredential = ["responses", "vault", "review", "sentinel"].join("-");
  const commonCredential = ["sk", "responses", "review", "sentinel"].join("-");
  return {
    arbitraryPosixPath: "/custom-root/private file.mov",
    posixPath: "/Users/reviewer/responses/private.mov",
    fileUrl: "file:///home/reviewer/responses.txt",
    windowsPath: "D:\\private\\responses.txt",
    assignment: ["pass", "word=", commonCredential].join(""),
    authorization: ["Authorization: Bearer ", vaultCredential].join(""),
    commonCredential,
    clientPath: "/Volumes/reviewer client/视频.txt",
    vaultCredential
  };
}

function sensitiveDependencyError(pathValue: string, credential: string): Error {
  const error = new Error(`client failed at ${pathValue} with ${credential}`) as Error & {
    code: string;
    details: { path: string; credential: string };
  };
  error.code = `CLIENT_${credential}`;
  error.details = { path: pathValue, credential };
  return error;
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
