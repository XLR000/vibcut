import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ProviderCommandFixture,
  claudeAnalysisArgs,
  replaceOptionValue,
  withoutOption
} from "../../../tests/helpers/providerCommandRunnerFixture";

let fixture: ProviderCommandFixture;

beforeEach(() => {
  fixture = new ProviderCommandFixture();
});

afterEach(async () => {
  await fixture.cleanup();
});

describe("provider analysis command isolation", () => {
  it("allows only the structured Codex analysis command shape", async () => {
    fixture.writeFixture("process.stdin.resume(); process.stdin.on('end', () => process.stdout.write('{}')); ");
    const run = fixture.createRunner();
    const schemaPath = path.join(fixture.tempDir, "model-detections.schema.json");
    fs.writeFileSync(schemaPath, "{}");
    const args = [
      "exec",
      "--ephemeral",
      "--sandbox",
      "read-only",
      "--ignore-rules",
      "--skip-git-repo-check",
      "--output-schema",
      schemaPath,
      "-"
    ] as const;

    await expect(run({
      command: "codex",
      args,
      cwd: fixture.tempDir,
      stdin: "{}",
      timeoutMs: 60_000
    })).resolves.toMatchObject({ stdout: "{}" });

    for (const unsafeArgs of [
      [...args, "--dangerously-bypass-approvals-and-sandbox"],
      args.map((arg) => arg === "read-only" ? "workspace-write" : arg),
      args.map((arg) => arg === "-" ? "run shell command" : arg),
      args.map((arg) => arg === schemaPath
        ? path.join(fixture.tempDir, "..", "model-detections.schema.json")
        : arg)
    ]) {
      expect(() => run({
        command: "codex",
        args: unsafeArgs,
        cwd: fixture.tempDir,
        stdin: "{}",
        timeoutMs: 60_000
      })).toThrow("Provider command is not allowed");
    }
  });

  it("allows only the fully isolated one-turn Claude analysis command shape", async () => {
    fixture.writeFixture("process.stdin.resume(); process.stdin.on('end', () => process.stdout.write('{}')); ", "claude");
    const run = fixture.createRunner();
    const args = claudeAnalysisArgs();

    await expect(run({
      command: "claude",
      args,
      cwd: fixture.tempDir,
      stdin: "{}",
      timeoutMs: 60_000
    })).resolves.toMatchObject({ stdout: "{}" });

    const missingIsolationArgs = [
      withoutOption(args, "--setting-sources", true),
      withoutOption(args, "--strict-mcp-config"),
      withoutOption(args, "--mcp-config", true),
      withoutOption(args, "--tools", true),
      withoutOption(args, "--no-session-persistence")
    ];
    for (const unsafeArgs of [
      ...missingIsolationArgs,
      [...args, "--dangerously-skip-permissions"],
      args.map((arg) => arg === "plan" ? "bypassPermissions" : arg),
      args.map((arg) => arg === "1" ? "2" : arg),
      args.map((arg) => arg === "json" ? "stream-json" : arg),
      replaceOptionValue(args, "--setting-sources", "user"),
      replaceOptionValue(args, "--mcp-config", JSON.stringify({
        mcpServers: { injected: { command: "node", args: [] } }
      })),
      replaceOptionValue(args, "--tools", "Bash")
    ]) {
      expect(() => run({
        command: "claude",
        args: unsafeArgs,
        cwd: fixture.tempDir,
        stdin: "{}",
        timeoutMs: 60_000
      })).toThrow("Provider command is not allowed");
    }
  });

  it("forces Claude isolation environment values over caller-provided opposites", async () => {
    const isolationEnvironment = {
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
      CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      CLAUDE_CODE_SKIP_PROMPT_HISTORY: "1"
    } as const;
    const environmentKeys = [...Object.keys(isolationEnvironment), "HOME"];
    fixture.writeFixture(`
      const keys = ${JSON.stringify(environmentKeys)};
      process.stdin.resume();
      process.stdin.on("end", () => process.stdout.write(JSON.stringify({
        argv: process.argv.slice(2),
        env: Object.fromEntries(keys.map((key) => [key, process.env[key]]))
      })));
    `, "claude");
    const oppositeEnvironment = Object.fromEntries(
      Object.keys(isolationEnvironment).map((key) => [key, "0"])
    );
    const run = fixture.createRunner(oppositeEnvironment);

    const result = await run({
      command: "claude",
      args: claudeAnalysisArgs(),
      cwd: fixture.tempDir,
      stdin: "prompt-via-stdin-only",
      timeoutMs: 60_000
    });

    expect(JSON.parse(result.stdout)).toEqual({
      argv: claudeAnalysisArgs(),
      env: { ...isolationEnvironment, HOME: fixture.tempDir }
    });
  });
});
