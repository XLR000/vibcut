import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderConfigSummary } from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { ProviderCommandRunner } from "../providers/providerCommandRunner";
import { CodexProviderAdapter } from "./codexProviderAdapter";
import type { AgentProviderInput } from "./providerAdapters";

const temporaryDirectories: string[] = [];

afterEach(() => {
  temporaryDirectories.splice(0).forEach((directory) => {
    fs.rmSync(directory, { recursive: true, force: true });
  });
});

describe("CodexProviderAdapter", () => {
  it("sanitizes every outbound text field and redacts runner failures", async () => {
    const values = sensitiveValues();
    let capturedPrompt = "";
    const runCommand = vi.fn<ProviderCommandRunner>(async (command) => {
      capturedPrompt = command.stdin ?? "";
      throw new Error(JSON.stringify(values));
    });
    const adapter = new CodexProviderAdapter({ runCommand, createTemporaryDirectory });

    const error = await adapter.analyze(input({
      instruction: `压紧 ${values.posixPath} ${values.assignment}`,
      skillRules: `保留事实 ${values.windowsPath} ${values.authorization}`,
      transcript: transcript(`第一句 ${values.linuxPath} ${values.commonCredential}`)
    })).catch((reason: unknown) => reason);

    expect(JSON.parse(capturedPrompt)).toMatchObject({
      input: {
        instruction: "压紧 [redacted] [redacted]",
        skillRules: "保留事实 [redacted] [redacted]",
        transcript: [
          expect.objectContaining({ text: "第一句 [redacted] [redacted]" }),
          expect.objectContaining({ text: "第二句" })
        ]
      }
    });
    for (const value of Object.values(values)) {
      expect(capturedPrompt).not.toContain(value);
      expect(JSON.stringify(error)).not.toContain(value);
    }
  });

  it("runs structured analysis in an isolated read-only ephemeral session", async () => {
    let capturedPrompt = "";
    let capturedSchema: unknown;
    const runCommand = vi.fn<ProviderCommandRunner>(async (command) => {
      capturedPrompt = command.stdin ?? "";
      const schemaPath = command.args[command.args.indexOf("--output-schema") + 1];
      capturedSchema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
      expect(fs.readdirSync(command.cwd)).toEqual([path.basename(schemaPath)]);
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          detections: [{
            startMs: 1_100,
            endMs: 1_600,
            action: "remove_phrase",
            reason: "重复解释",
            riskLevel: "medium"
          }]
        }),
        stderr: ""
      };
    });
    const controller = new AbortController();
    const adapter = new CodexProviderAdapter({
      runCommand,
      createTemporaryDirectory: createTemporaryDirectory
    });

    const detections = await adapter.analyze(input({ signal: controller.signal }));

    const command = runCommand.mock.calls[0][0];
    expect(command).toMatchObject({
      command: "codex",
      args: [
        "exec",
        "--ephemeral",
        "--sandbox",
        "read-only",
        "--ignore-rules",
        "--skip-git-repo-check",
        "--output-schema",
        expect.stringMatching(/model-detections\.schema\.json$/u),
        "-"
      ],
      timeoutMs: 60_000,
      signal: controller.signal
    });
    expect(command.cwd).not.toBe(process.cwd());
    expect(path.dirname(command.args[7])).toBe(command.cwd);
    expect(fs.existsSync(command.cwd)).toBe(false);
    expect(capturedSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["detections"]
    });

    const prompt = JSON.parse(capturedPrompt) as Record<string, unknown>;
    expect(prompt).toMatchObject({
      task: expect.stringContaining("JSON"),
      input: {
        instruction: "压紧节奏\n\n以下是本次选用的 Skill 规则：\n保留事实数字",
        transcript: [
          { startMs: 1_000, endMs: 2_000, text: "第一句" },
          { startMs: 2_000, endMs: 3_000, text: "第二句" }
        ]
      }
    });
    for (const privateValue of [
      "/Users/private/project/video.mp4",
      "transcript-1",
      "project-1",
      "media-1"
    ]) {
      expect(capturedPrompt).not.toContain(privateValue);
    }
    expect(detections).toEqual([
      expect.objectContaining({
        action: "remove_phrase",
        reason: "重复解释",
        riskLevel: "high",
        selected: false,
        metadata: { source: "model" }
      }),
      expect.objectContaining({ action: "remove_pause", metadata: { source: "local" } })
    ]);
  });

  it("forwards an already-aborted signal without starting Codex", async () => {
    const runCommand = vi.fn<ProviderCommandRunner>();
    const controller = new AbortController();
    controller.abort();
    const adapter = new CodexProviderAdapter({ runCommand });

    await expect(adapter.analyze(input({ signal: controller.signal })))
      .rejects.toThrow("Agent 分析已取消");
    expect(runCommand).not.toHaveBeenCalled();
  });
});

function createTemporaryDirectory(): Promise<string> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-codex-adapter-test-"));
  temporaryDirectories.push(directory);
  return Promise.resolve(directory);
}

function input(overrides: Partial<AgentProviderInput> = {}): AgentProviderInput {
  return {
    transcript: transcript(),
    instruction: "压紧节奏\n\n以下是本次选用的 Skill 规则：\n保留事实数字",
    skillRules: "",
    provider: provider(),
    localDetections: [{
      kind: "pause",
      startMs: 2_000,
      endMs: 2_100,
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

function transcript(firstText = "第一句"): TranscriptSummary {
  return {
    id: "transcript-1",
    projectId: "project-1",
    mediaAssetId: "media-1",
    sourceAssetId: "/Users/private/project/video.mp4",
    language: "zh",
    confidence: 0.98,
    createdAt: 1,
    updatedAt: 1,
    segments: [
      segment("segment-1", 1_000, 2_000, firstText, 0),
      segment("segment-2", 2_000, 3_000, "第二句", 1)
    ]
  };
}

function sensitiveValues() {
  const privateValue = ["codex", "review", "credential", "sentinel"].join("-");
  const commonCredential = ["sk", "codex", "review", "sentinel"].join("-");
  return {
    posixPath: "/Users/reviewer/codex/private.mov",
    linuxPath: "/home/reviewer/codex/transcript.txt",
    windowsPath: "C:\\Users\\reviewer\\codex.txt",
    assignment: ["se", "cret=", commonCredential].join(""),
    authorization: ["Authorization: Bearer ", privateValue].join(""),
    commonCredential,
    privateValue
  };
}

function segment(id: string, startMs: number, endMs: number, text: string, position: number) {
  return {
    id,
    transcriptId: "transcript-1",
    startMs,
    endMs,
    text,
    confidence: 0.98,
    position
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
