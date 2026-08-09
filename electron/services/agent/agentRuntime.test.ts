import { describe, expect, it, vi } from "vitest";
import type { ProviderConfigSummary } from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import { AgentRuntime } from "./agentRuntime";

const transcript: TranscriptSummary = {
  id: "transcript-1",
  projectId: "project-1",
  mediaAssetId: "video-1",
  sourceAssetId: null,
  language: "zh",
  confidence: null,
  createdAt: 1,
  updatedAt: 1,
  segments: [
    {
      id: "segment-1",
      transcriptId: "transcript-1",
      startMs: 0,
      endMs: 1_000,
      text: "第一句",
      confidence: 0.9,
      position: 0
    },
    {
      id: "segment-2",
      transcriptId: "transcript-1",
      startMs: 2_000,
      endMs: 3_000,
      text: "第二句",
      confidence: 0.9,
      position: 1
    }
  ]
};

describe("AgentRuntime", () => {
  it("uses the local built-in skill when no cloud provider is connected", async () => {
    const runtime = new AgentRuntime([]);

    await expect(runtime.analyze({
      transcript,
      instruction: "节奏紧一点",
      cloudAiEnabled: false,
      provider: null
    })).resolves.toEqual(expect.objectContaining({
      providerType: null,
      detections: [expect.objectContaining({ kind: "pause", selected: true })]
    }));
  });

  it("surfaces a redacted connected-provider failure for retry", async () => {
    const runtime = new AgentRuntime([{
      providerType: "Codex",
      analyze: vi.fn(async () => {
        throw new Error("Codex Agent 分析失败");
      })
    }]);

    await expect(runtime.analyze({
      transcript,
      instruction: "去停顿",
      cloudAiEnabled: true,
      provider: provider("Codex")
    })).rejects.toThrow("Codex Agent 分析失败");
  });

  it("delegates to the matching connected provider adapter", async () => {
    const analyze = vi.fn().mockResolvedValue([]);
    const runtime = new AgentRuntime([{ providerType: "ClaudeCode", analyze }]);

    await expect(runtime.analyze({
      transcript,
      instruction: "少删例子",
      cloudAiEnabled: true,
      provider: provider("ClaudeCode")
    })).resolves.toEqual({ detections: [], providerType: "ClaudeCode" });
    expect(analyze).toHaveBeenCalledWith(expect.objectContaining({
      transcript,
      instruction: "少删例子",
      provider: provider("ClaudeCode"),
      localDetections: expect.any(Array)
    }));
  });

  it("fails closed on a mismatched provider preset without invoking the adapter", async () => {
    const analyze = vi.fn().mockResolvedValue([]);
    const runtime = new AgentRuntime([{ providerType: "Codex", analyze }]);
    const mismatched = {
      ...provider("Codex"),
      preset: "claude-code-cli"
    } as ProviderConfigSummary;

    await expect(runtime.analyze({
      transcript,
      instruction: "分析",
      cloudAiEnabled: true,
      provider: mismatched
    })).rejects.toThrow("Provider configuration is unavailable");
    expect(analyze).not.toHaveBeenCalled();
  });

  it("returns local detections without calling a connected adapter when cloud AI is disabled", async () => {
    const analyze = vi.fn().mockResolvedValue([]);
    const runtime = new AgentRuntime([{ providerType: "Codex", analyze }]);

    await expect(runtime.analyze({
      transcript,
      instruction: "去停顿",
      cloudAiEnabled: false,
      provider: provider("Codex")
    })).resolves.toEqual(expect.objectContaining({
      providerType: null,
      detections: [expect.objectContaining({ kind: "pause", selected: true })]
    }));
    expect(analyze).not.toHaveBeenCalled();
  });
});

function provider(providerType: ProviderConfigSummary["providerType"]): ProviderConfigSummary {
  return {
    id: "provider-1",
    providerType,
    displayName: providerType,
    authStatus: "connected",
    modelId: null,
    reasoningLevel: null,
    preset: providerType === "Codex"
      ? "codex-cli"
      : providerType === "ClaudeCode"
        ? "claude-code-cli"
        : "custom-responses",
    baseUrl: null,
    lastError: null,
    credentialConfigured: true,
    isDefault: true,
    createdAt: 1,
    updatedAt: 1
  };
}
