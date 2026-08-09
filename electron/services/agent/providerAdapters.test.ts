import { describe, expect, it, vi } from "vitest";
import { createProviderAdapters, type AgentProviderInput } from "./providerAdapters";
import { buildModelAnalysisPrompt } from "./providerAdapterSupport";

describe("createProviderAdapters", () => {
  it("constructs exactly one adapter for every supported provider type", () => {
    const adapters = createProviderAdapters({
      resolveCredential: vi.fn(async () => null)
    });

    expect(adapters.map((adapter) => adapter.providerType)).toEqual([
      "Codex",
      "ClaudeCode",
      "ThirdPartyAPI"
    ]);
  });

  it("includes only the minimal non-executable local candidate summaries", () => {
    const prompt = buildModelAnalysisPrompt(providerInput());
    const parsed = JSON.parse(prompt) as {
      task: string;
      constraints: string[];
      input: Record<string, unknown>;
    };

    expect(parsed.task).toContain("local candidates");
    expect(parsed.constraints.join(" ")).toContain("non-executable suggestions");
    expect(parsed.input.localCandidates).toEqual([{
      startMs: 2_000,
      endMs: 2_300,
      action: "remove_pause",
      risk: "low"
    }]);
    for (const privateValue of [
      "local-db-id",
      "/private/local candidate/视频.mov",
      "media-local-id",
      "本地规则详情",
      "停顿原文"
    ]) {
      expect(prompt).not.toContain(privateValue);
    }
  });

  it("fails closed when local candidate source text contains a path marker", () => {
    const input = providerInput();
    input.localDetections[0].text = "/tmp/private candidate/视频.mov";

    expect(() => buildModelAnalysisPrompt(input))
      .toThrow("模型分析上下文无法安全清洗");
  });
});

function providerInput(): AgentProviderInput {
  return {
    transcript: {
      id: "transcript-local-id",
      projectId: "project-local-id",
      mediaAssetId: "media-local-id",
      sourceAssetId: "/private/source media/视频.mov",
      language: "zh",
      confidence: 1,
      createdAt: 1,
      updatedAt: 1,
      segments: [{
        id: "segment-local-id",
        transcriptId: "transcript-local-id",
        startMs: 1_000,
        endMs: 2_000,
        text: "第一句",
        confidence: 1,
        position: 0
      }]
    },
    instruction: "压紧节奏",
    skillRules: "保留事实",
    provider: {
      id: "provider-local-id",
      providerType: "Codex",
      displayName: "Codex",
      authStatus: "connected",
      modelId: null,
      reasoningLevel: null,
      preset: "codex-cli",
      baseUrl: null,
      lastError: null,
      credentialConfigured: false,
      isDefault: true,
      createdAt: 1,
      updatedAt: 1
    },
    localDetections: [{
      kind: "pause",
      startMs: 2_000,
      endMs: 2_300,
      text: "停顿原文",
      confidence: 1,
      metadata: {
        id: "local-db-id",
        sourcePath: "/private/local candidate/视频.mov"
      },
      action: "remove_pause",
      reason: "本地规则详情",
      riskLevel: "low",
      selected: true
    }]
  };
}
