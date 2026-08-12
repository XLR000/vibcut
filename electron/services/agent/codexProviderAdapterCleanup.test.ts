import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ProviderConfigSummary } from "../../../src/shared/providers/types";
import type { ProviderCommandRunner } from "../providers/providerCommandRunner";
import { CodexProviderAdapter } from "./codexProviderAdapter";
import type { AgentProviderInput } from "./providerAdapterContract";

describe("CodexProviderAdapter temporary schema cleanup", () => {
  it("removes the temporary directory and redacts a schema write failure", async () => {
    const privateValue = ["schema", "write", "private", "sentinel"].join("-");
    const privatePath = "/custom-root/private schema/model.json";
    const runCommand = vi.fn<ProviderCommandRunner>();
    let directory: string | null = null;
    const createTemporaryDirectory = async () => {
      directory = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-codex-schema-failure-"));
      return directory;
    };
    const writeSchemaFile = vi.fn(async () => {
      throw new Error(`cannot write ${privatePath} with ${privateValue}`);
    });

    try {
      const adapter = new CodexProviderAdapter({
        runCommand,
        createTemporaryDirectory,
        writeSchemaFile
      });

      const error = await adapter.analyze(input()).catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe("Codex Agent 分析失败");
      expect((error as Error).stack).not.toContain(privatePath);
      expect((error as Error).stack).not.toContain(privateValue);
      expect(writeSchemaFile).toHaveBeenCalledOnce();
      expect(runCommand).not.toHaveBeenCalled();
      expect(directory).not.toBeNull();
      expect(fs.existsSync(directory!)).toBe(false);
    } finally {
      if (directory) fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

function input(): AgentProviderInput {
  return {
    transcript: {
      id: "transcript-1",
      projectId: "project-1",
      mediaAssetId: "media-1",
      sourceAssetId: null,
      language: "zh",
      confidence: 1,
      createdAt: 1,
      updatedAt: 1,
      segments: [{
        id: "segment-1",
        transcriptId: "transcript-1",
        startMs: 0,
        endMs: 1_000,
        text: "第一句",
        confidence: 1,
        position: 0
      }]
    },
    instruction: "压紧节奏",
    skillRules: "保留事实",
    provider: provider(),
    localDetections: []
  };
}

function provider(): ProviderConfigSummary {
  return {
    id: "codex-provider",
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
  };
}
