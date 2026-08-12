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
  it("fails closed before starting Codex when outbound context contains a path marker", async () => {
    const values = sensitiveValues();
    const runCommand = vi.fn<ProviderCommandRunner>();
    const createDirectory = vi.fn(createTemporaryDirectory);
    const adapter = new CodexProviderAdapter({ runCommand, createTemporaryDirectory: createDirectory });

    const error = await adapter.analyze(input({
      instruction: `压紧 ${values.arbitraryPosixPath} ${values.privateValue}`
    })).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("模型分析上下文无法安全清洗");
    expectErrorSurfaceNotToContain(error as Error, [values.arbitraryPosixPath, values.privateValue]);
    expect(createDirectory).not.toHaveBeenCalled();
    expect(runCommand).not.toHaveBeenCalled();
  });

  it("blocks a Chinese-adjacent POSIX path and allows legal slash controls", async () => {
    const unsafePath = "/Users/alice/Secret Project/video.mov";
    const runCommand = vi.fn<ProviderCommandRunner>(async () => ({
      exitCode: 0,
      stdout: JSON.stringify({ detections: [] }),
      stderr: ""
    }));
    const adapter = new CodexProviderAdapter({ runCommand, createTemporaryDirectory });

    const error = await adapter.analyze(input({
      instruction: `文件在${unsafePath}`
    })).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("模型分析上下文无法安全清洗");
    expectErrorSurfaceNotToContain(error as Error, [unsafePath]);
    expect(runCommand).not.toHaveBeenCalled();

    await adapter.analyze(input({
      instruction: "参考 https://example.com/video/path、抖音/小红书和 A/B test"
    }));
    expect(runCommand).toHaveBeenCalledOnce();
  });

  it("redacts runner message, stack, and business fields", async () => {
    const values = sensitiveValues();
    const runCommand = vi.fn<ProviderCommandRunner>(async () => {
      throw sensitiveDependencyError(values.runnerPath, values.privateValue);
    });
    const adapter = new CodexProviderAdapter({ runCommand, createTemporaryDirectory });

    const error = await adapter.analyze(input()).catch((reason: unknown) => reason);

    expect(runCommand).toHaveBeenCalledOnce();
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Codex Agent 分析失败");
    expectErrorSurfaceNotToContain(error as Error, [values.runnerPath, values.privateValue]);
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
    arbitraryPosixPath: "/usr/local/bin/private tool",
    posixPath: "/Users/reviewer/codex/private.mov",
    linuxPath: "/home/reviewer/codex/transcript.txt",
    windowsPath: "C:\\Users\\reviewer\\codex.txt",
    assignment: ["se", "cret=", commonCredential].join(""),
    authorization: ["Authorization: Bearer ", privateValue].join(""),
    commonCredential,
    runnerPath: "/tmp/reviewer runner/视频.txt",
    privateValue
  };
}

function sensitiveDependencyError(pathValue: string, credential: string): Error {
  const error = new Error(`runner failed at ${pathValue} with ${credential}`) as Error & {
    code: string;
    details: { path: string; credential: string };
  };
  error.code = `RUNNER_${credential}`;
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
