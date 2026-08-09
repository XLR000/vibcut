import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createProviderCommandRunner,
  ProviderCommandError
} from "./providerCommandRunner";

let tempDir: string;
const fixturePids = new Set<number>();

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-command-"));
});

afterEach(async () => {
  for (const pid of fixturePids) {
    await cleanupFixtureProcess(pid);
  }
  fixturePids.clear();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("provider command runner", () => {
  it("allows only the structured Codex analysis command shape", async () => {
    writeFixture("process.stdin.resume(); process.stdin.on('end', () => process.stdout.write('{}')); ");
    const run = createRunner();
    const schemaPath = path.join(tempDir, "model-detections.schema.json");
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
      cwd: tempDir,
      stdin: "{}",
      timeoutMs: 60_000
    })).resolves.toMatchObject({ stdout: "{}" });

    for (const unsafeArgs of [
      [...args, "--dangerously-bypass-approvals-and-sandbox"],
      args.map((arg) => arg === "read-only" ? "workspace-write" : arg),
      args.map((arg) => arg === "-" ? "run shell command" : arg),
      args.map((arg) => arg === schemaPath
        ? path.join(tempDir, "..", "model-detections.schema.json")
        : arg)
    ]) {
      expect(() => run({
        command: "codex",
        args: unsafeArgs,
        cwd: tempDir,
        stdin: "{}",
        timeoutMs: 60_000
      })).toThrow("Provider command is not allowed");
    }
  });

  it("allows only the fully isolated one-turn Claude analysis command shape", async () => {
    writeFixture("process.stdin.resume(); process.stdin.on('end', () => process.stdout.write('{}')); ", "claude");
    const run = createRunner();
    const args = claudeAnalysisArgs();

    await expect(run({
      command: "claude",
      args,
      cwd: tempDir,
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
        cwd: tempDir,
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
    writeFixture(`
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
    const run = createRunner(oppositeEnvironment);

    const result = await run({
      command: "claude",
      args: claudeAnalysisArgs(),
      cwd: tempDir,
      stdin: "prompt-via-stdin-only",
      timeoutMs: 60_000
    });

    expect(JSON.parse(result.stdout)).toEqual({
      argv: claudeAnalysisArgs(),
      env: { ...isolationEnvironment, HOME: tempDir }
    });
  });

  it("delivers stdin to an allowed provider command", async () => {
    writeFixture("process.stdin.on('data', (chunk) => process.stdout.write(chunk));");
    const run = createRunner();

    await expect(run(commandInput({ stdin: "transcript text" }))).resolves.toMatchObject({
      stdout: "transcript text",
      stderr: "",
      exitCode: 0
    });
  });

  it("terminates the child process when cancelled", async () => {
    writeFixture("setInterval(() => undefined, 1_000);");
    const run = createRunner();
    const controller = new AbortController();
    const operation = run(commandInput({ signal: controller.signal }));

    controller.abort();

    await expect(operation).rejects.toMatchObject({ kind: "cancelled" });
  });

  it("uses SIGKILL after the fallback window when a cancelled child ignores SIGTERM", async () => {
    const fixture = writeSigtermIgnoringFixture();
    const run = createRunner({}, 40);
    const controller = new AbortController();
    const operation = run(commandInput({ signal: controller.signal }));
    const pid = Number(await waitForFile(fixture.pidPath));
    fixturePids.add(pid);
    const startedAt = Date.now();

    controller.abort();

    await expect(operation).rejects.toMatchObject({ kind: "cancelled" });
    const elapsedMs = Date.now() - startedAt;
    await waitFor(() => fs.existsSync(fixture.sigtermPath), "fixture to observe SIGTERM");
    await waitFor(() => !isProcessAlive(pid), "fixture to exit after SIGKILL");
    fixturePids.delete(pid);

    expect(elapsedMs).toBeGreaterThanOrEqual(40);
    expect(elapsedMs).toBeLessThan(500);
  });

  it("uses SIGKILL after the fallback window when a timed-out child ignores SIGTERM", async () => {
    const fixture = writeSigtermIgnoringFixture();
    const run = createRunner({}, 40);
    const operation = run(commandInput({ timeoutMs: 1_500 }));
    const outcome = operation.then(
      () => ({ type: "resolved" as const }),
      (reason: unknown) => ({ type: "rejected" as const, reason })
    );
    let pid: number | null = null;

    try {
      pid = Number(await waitForFile(fixture.pidPath));
      fixturePids.add(pid);
      const fixturePid = pid;

      await expect(outcome).resolves.toMatchObject({
        type: "rejected",
        reason: { kind: "timeout" }
      });
      await waitFor(() => fs.existsSync(fixture.sigtermPath), "fixture to observe SIGTERM");
      await waitFor(() => !isProcessAlive(fixturePid), "fixture to exit after SIGKILL");
    } finally {
      if (pid === null) await outcome;
      else await cleanupFixtureProcess(pid);
    }
  });

  it("terminates the child process when its timeout expires", async () => {
    writeFixture("setInterval(() => undefined, 1_000);");
    const run = createRunner();

    await expect(run(commandInput({ timeoutMs: 20 }))).rejects.toMatchObject({ kind: "timeout" });
  });

  it("redacts stdin and credentials from a non-zero exit error", async () => {
    const prompt = "private transcript instruction";
    const credential = "private-credential-material";
    writeFixture(
      `process.stdin.on('data', (chunk) => process.stderr.write(\`prompt=\${chunk}; api_key=${credential}\\n\`)); process.stdin.on('end', () => process.exit(7));`
    );
    const run = createRunner();

    const error = await run(commandInput({ stdin: prompt })).catch((reason: unknown) => reason);

    expect(error).toMatchObject({
      kind: "failed",
      message: expect.not.stringContaining(prompt)
    });
    expect(error).toBeInstanceOf(ProviderCommandError);
    expect((error as Error).message).not.toContain(credential);
  });

  it("never exposes raw process output from a failed command", async () => {
    const stdin = "stdin-sentinel-value";
    const authorization = "Authorization: arbitrary-secret";
    const bareValue = "opaque-credential-material";
    const stdout = "stdout-sentinel-value";
    writeFixture(
      `process.stdout.write(${JSON.stringify(stdout)}); process.stderr.write(${JSON.stringify(`${authorization}\n${bareValue}\n${stdin}`)}); process.exit(1);`
    );
    const run = createRunner();

    let error: Error | null = null;
    try {
      await run(commandInput({ stdin }));
    } catch (reason) {
      error = reason as Error;
    }
    if (!error) throw new Error("Expected provider command to fail");
    const visibleErrorState = JSON.stringify({
      error,
      message: error.message,
      stack: error.stack,
      enumerable: Object.values(error)
    });

    expect(error).toBeInstanceOf(ProviderCommandError);
    expect(error.message).toBe("Provider command failed");
    expect(error.message.length).toBeLessThanOrEqual(4_000);
    for (const value of [authorization, bareValue, stdin, stdout]) {
      expect(error.message).not.toContain(value);
      expect(visibleErrorState).not.toContain(value);
    }
  });

  it("classifies an unsupported Claude auth command without preserving stderr", async () => {
    writeFixture("process.stderr.write('unknown command: auth'); process.exit(1);", "claude");
    const run = createRunner();

    const error = await run({
      command: "claude",
      args: ["auth", "status"],
      cwd: tempDir,
      timeoutMs: 5_000
    }).catch((reason: unknown) => reason);

    expect(error).toMatchObject({
      kind: "failed",
      reason: "unsupported_command",
      message: "Provider command failed"
    });
    expect(JSON.stringify(error)).not.toContain("unknown command");
  });

  it("terminates the child process when combined output exceeds one megabyte", async () => {
    writeFixture("process.stdout.write('x'.repeat(1_048_577)); setInterval(() => undefined, 1_000);");
    const run = createRunner();

    await expect(run(commandInput())).rejects.toMatchObject({ kind: "output_limit" });
  });
});

function createRunner(extraEnvironment: NodeJS.ProcessEnv = {}, forceKillDelayMs?: number) {
  return createProviderCommandRunner({
    environment: {
      PATH: `${tempDir}${path.delimiter}${process.env.PATH ?? ""}`,
      HOME: tempDir,
      ...extraEnvironment
    },
    forceKillDelayMs
  });
}

function claudeAnalysisArgs(): string[] {
  return [
    "-p",
    "--output-format",
    "json",
    "--permission-mode",
    "plan",
    "--max-turns",
    "1",
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    JSON.stringify({ mcpServers: {} }),
    "--tools",
    "",
    "--no-session-persistence"
  ];
}

function withoutOption(args: readonly string[], option: string, hasValue = false): string[] {
  const index = args.indexOf(option);
  return args.filter((_arg, candidateIndex) =>
    candidateIndex !== index && (!hasValue || candidateIndex !== index + 1)
  );
}

function replaceOptionValue(args: readonly string[], option: string, value: string): string[] {
  const index = args.indexOf(option);
  return args.map((arg, candidateIndex) => candidateIndex === index + 1 ? value : arg);
}

function commandInput(overrides: Partial<{
  stdin: string;
  timeoutMs: number;
  signal: AbortSignal;
}> = {}) {
  return {
    command: "codex" as const,
    args: ["login", "status"],
    cwd: tempDir,
    timeoutMs: 5_000,
    ...overrides
  };
}

function writeFixture(source: string, command = "codex"): void {
  const fixturePath = path.join(tempDir, command);
  fs.writeFileSync(fixturePath, `#!/usr/bin/env node\n${source}\n`, { mode: 0o755 });
}

function writeSigtermIgnoringFixture(): { pidPath: string; sigtermPath: string } {
  const pidPath = path.join(tempDir, "ignoring-child.pid");
  const sigtermPath = path.join(tempDir, "sigterm-observed");
  writeFixture(`
    const fs = require("node:fs");
    process.on("SIGTERM", () => fs.writeFileSync(${JSON.stringify(sigtermPath)}, "ignored"));
    fs.writeFileSync(${JSON.stringify(pidPath)}, String(process.pid));
    setInterval(() => undefined, 1_000);
  `);
  return { pidPath, sigtermPath };
}

async function waitForFile(filePath: string): Promise<string> {
  await waitFor(() => fs.existsSync(filePath), `fixture file ${filePath}`);
  return fs.readFileSync(filePath, "utf8");
}

async function waitFor(check: () => boolean, description: string): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (!check()) {
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${description}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}

async function cleanupFixtureProcess(pid: number): Promise<void> {
  if (isProcessAlive(pid)) {
    process.kill(pid, "SIGKILL");
    await waitFor(() => !isProcessAlive(pid), "fixture cleanup");
  }
  fixturePids.delete(pid);
}
