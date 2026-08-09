import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderConfigSummary } from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { ProviderCommandRunner } from "../providers/providerCommandRunner";
import { ClaudeCodeProviderAdapter } from "./claudeCodeProviderAdapter";
import type { AgentProviderInput } from "./providerAdapters";

const temporaryDirectories: string[] = [];

afterEach(() => {
  temporaryDirectories.splice(0).forEach((directory) => {
    fs.rmSync(directory, { recursive: true, force: true });
  });
});

describe("ClaudeCodeProviderAdapter", () => {
  it("sanitizes every outbound text field and redacts runner failures", async () => {
    const values = sensitiveValues();
    let capturedPrompt = "";
    const runCommand = vi.fn<ProviderCommandRunner>(async (command) => {
      capturedPrompt = command.stdin ?? "";
      throw new Error(JSON.stringify(values));
    });
    const adapter = new ClaudeCodeProviderAdapter({ runCommand, createTemporaryDirectory });

    const error = await adapter.analyze(input({
      instruction: `删冗余 ${values.fileUrl} ${values.assignment}`,
      skillRules: `规则 ${values.uncPath} ${values.authorization}`,
      transcript: transcript(`嗯 ${values.linuxPath} ${values.commonCredential}`)
    })).catch((reason: unknown) => reason);

    expect(JSON.parse(capturedPrompt)).toMatchObject({
      input: {
        instruction: "删冗余 [redacted] [redacted]",
        skillRules: "规则 [redacted] [redacted]",
        transcript: [
          expect.objectContaining({ text: "嗯 [redacted] [redacted]" }),
          expect.objectContaining({ text: "这是第二句" })
        ]
      }
    });
    for (const value of Object.values(values)) {
      expect(capturedPrompt).not.toContain(value);
      expect(JSON.stringify(error)).not.toContain(value);
    }
  });

  it("uses one-turn plan mode and parses the CLI result field", async () => {
    let capturedPrompt = "";
    const runCommand = vi.fn<ProviderCommandRunner>(async (command) => {
      capturedPrompt = command.stdin ?? "";
      expect(fs.readdirSync(command.cwd)).toEqual([]);
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          type: "result",
          subtype: "success",
          result: JSON.stringify({
            detections: [{
              startMs: 1_000,
              endMs: 1_400,
              action: "remove_filler",
              reason: "语气词",
              riskLevel: "low"
            }]
          })
        }),
        stderr: ""
      };
    });
    const controller = new AbortController();
    const adapter = new ClaudeCodeProviderAdapter({
      runCommand,
      createTemporaryDirectory
    });

    const detections = await adapter.analyze(input({ signal: controller.signal }));

    const command = runCommand.mock.calls[0][0];
    expect(command).toMatchObject({
      command: "claude",
      args: [
        "-p",
        "--output-format",
        "json",
        "--permission-mode",
        "plan",
        "--max-turns",
        "1"
      ],
      timeoutMs: 60_000,
      signal: controller.signal
    });
    expect(command.cwd).not.toBe(process.cwd());
    expect(fs.existsSync(command.cwd)).toBe(false);
    expect(JSON.parse(capturedPrompt)).toMatchObject({
      task: expect.stringContaining("JSON"),
      input: {
        instruction: "删除无意义表达",
        transcript: [
          { startMs: 800, endMs: 1_600, text: "嗯，2026 年先说结论" },
          { startMs: 1_600, endMs: 2_500, text: "这是第二句" }
        ]
      }
    });
    expect(capturedPrompt).not.toContain("project-private-path");
    expect(detections).toEqual([
      expect.objectContaining({
        action: "remove_filler",
        reason: "语气词",
        riskLevel: "high",
        selected: false,
        metadata: { source: "model" }
      }),
      expect.objectContaining({ action: "remove_pause", metadata: { source: "local" } })
    ]);
  });

  it("does not start Claude after cancellation", async () => {
    const runCommand = vi.fn<ProviderCommandRunner>();
    const controller = new AbortController();
    controller.abort();
    const adapter = new ClaudeCodeProviderAdapter({ runCommand });

    await expect(adapter.analyze(input({ signal: controller.signal })))
      .rejects.toThrow("Agent 分析已取消");
    expect(runCommand).not.toHaveBeenCalled();
  });
});

function createTemporaryDirectory(): Promise<string> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-claude-adapter-test-"));
  temporaryDirectories.push(directory);
  return Promise.resolve(directory);
}

function input(overrides: Partial<AgentProviderInput> = {}): AgentProviderInput {
  return {
    transcript: transcript(),
    instruction: "删除无意义表达",
    skillRules: "",
    provider: provider(),
    localDetections: [{
      kind: "pause",
      startMs: 2_500,
      endMs: 2_700,
      text: "停顿",
      confidence: 1,
      metadata: { source: "local" },
      action: "remove_pause",
      reason: "本地规则",
      riskLevel: "low",
      selected: true
    }],
    ...overrides
  };
}

function transcript(firstText = "嗯，2026 年先说结论"): TranscriptSummary {
  return {
    id: "transcript-private",
    projectId: "project-private-path",
    mediaAssetId: "media-private",
    sourceAssetId: null,
    language: "zh",
    confidence: 0.98,
    createdAt: 1,
    updatedAt: 1,
    segments: [
      segment("segment-1", 800, 1_600, firstText, 0),
      segment("segment-2", 1_600, 2_500, "这是第二句", 1)
    ]
  };
}

function sensitiveValues() {
  const privateValue = ["claude", "review", "credential", "sentinel"].join("-");
  const commonCredential = ["sk", "claude", "review", "sentinel"].join("-");
  return {
    linuxPath: "/workspace/claude/private.txt",
    fileUrl: "file:///Users/reviewer/claude.txt",
    uncPath: "\\\\server\\claude\\secret.txt",
    assignment: ["to", "ken=", commonCredential].join(""),
    authorization: ["Authorization: Bearer ", privateValue].join(""),
    commonCredential,
    privateValue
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
    id: "claude-provider",
    providerType: "ClaudeCode",
    displayName: "Claude Code",
    authStatus: "connected",
    modelId: null,
    reasoningLevel: null,
    preset: "claude-code-cli",
    baseUrl: null,
    lastError: null,
    credentialConfigured: false,
    isDefault: true,
    createdAt: 1,
    updatedAt: 1
  };
}
