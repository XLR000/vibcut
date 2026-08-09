import { describe, expect, it, vi } from "vitest";
import type { ProviderConfigSummary, ProviderType } from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { ProviderCommandRunner } from "../providers/providerCommandRunner";
import type { ResponsesClient } from "../providers/responsesClient";
import { ClaudeCodeProviderAdapter } from "./claudeCodeProviderAdapter";
import { CodexProviderAdapter } from "./codexProviderAdapter";
import type { AgentProviderInput } from "./providerAdapterContract";
import { ResponsesProviderAdapter } from "./responsesProviderAdapter";

const UNSAFE_CONTEXTS = [
  ["adjacent hidden home-relative path", "文件在~/.env"],
  ["adjacent single-segment home-relative path", "文件在~/private"],
  ["adjacent single-segment POSIX path", "文件在/私密.mov"],
  ["adjacent nested Unicode POSIX path", "文件在/用户/私密视频.mov"],
  ["URL userinfo", "https://alice:private-password@example.com/video"]
] as const;

describe("provider adapter outbound privacy", () => {
  it.each(UNSAFE_CONTEXTS)("blocks %s before starting Codex", async (_label, unsafeContext) => {
    const runCommand = vi.fn<ProviderCommandRunner>();
    const createTemporaryDirectory = vi.fn(async () => "/unused-codex-directory");
    const adapter = new CodexProviderAdapter({ runCommand, createTemporaryDirectory });

    await expect(adapter.analyze(input(provider("Codex"), unsafeContext)))
      .rejects.toThrow("模型分析上下文无法安全清洗");
    expect(createTemporaryDirectory).not.toHaveBeenCalled();
    expect(runCommand).not.toHaveBeenCalled();
  });

  it.each(UNSAFE_CONTEXTS)("blocks %s before starting Claude", async (_label, unsafeContext) => {
    const runCommand = vi.fn<ProviderCommandRunner>();
    const createTemporaryDirectory = vi.fn(async () => "/unused-claude-directory");
    const adapter = new ClaudeCodeProviderAdapter({ runCommand, createTemporaryDirectory });

    await expect(adapter.analyze(input(provider("ClaudeCode"), unsafeContext)))
      .rejects.toThrow("模型分析上下文无法安全清洗");
    expect(createTemporaryDirectory).not.toHaveBeenCalled();
    expect(runCommand).not.toHaveBeenCalled();
  });

  it.each(UNSAFE_CONTEXTS)("blocks %s before sending a Responses request", async (_label, unsafeContext) => {
    const responsesClient: Pick<ResponsesClient, "create"> = { create: vi.fn() };
    const adapter = new ResponsesProviderAdapter({
      responsesClient,
      resolveCredential: async () => ["vault", "round", "five", "sentinel"].join("-")
    });

    await expect(adapter.analyze(input(provider("ThirdPartyAPI"), unsafeContext)))
      .rejects.toThrow("模型分析上下文无法安全清洗");
    expect(responsesClient.create).not.toHaveBeenCalled();
  });
});

function input(providerConfig: ProviderConfigSummary, unsafeContext: string): AgentProviderInput {
  return {
    transcript: transcript(),
    instruction: `剪紧 ${unsafeContext}`,
    skillRules: "保留事实",
    provider: providerConfig,
    localDetections: []
  };
}

function transcript(): TranscriptSummary {
  return {
    id: "transcript-round-five",
    projectId: "project-round-five",
    mediaAssetId: "media-round-five",
    sourceAssetId: null,
    language: "zh",
    confidence: 0.98,
    createdAt: 1,
    updatedAt: 1,
    segments: [{
      id: "segment-round-five",
      transcriptId: "transcript-round-five",
      startMs: 1_000,
      endMs: 2_000,
      text: "保留这句话",
      confidence: 0.98,
      position: 0
    }]
  };
}

function provider(providerType: ProviderType): ProviderConfigSummary {
  const isResponses = providerType === "ThirdPartyAPI";
  return {
    id: `${providerType}-round-five`,
    providerType,
    displayName: providerType,
    authStatus: "connected",
    modelId: isResponses ? "example-model" : null,
    reasoningLevel: isResponses ? "medium" : null,
    preset: providerType === "Codex"
      ? "codex-cli"
      : providerType === "ClaudeCode" ? "claude-code-cli" : "custom-responses",
    baseUrl: isResponses ? "https://responses.example.com/v1" : null,
    lastError: null,
    credentialConfigured: isResponses,
    isDefault: true,
    createdAt: 1,
    updatedAt: 1
  };
}
