import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createProviderCommandRunner,
  ProviderCommandError
} from "./providerCommandRunner";

let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-command-"));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("provider command runner", () => {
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

  it("terminates the child process when combined output exceeds one megabyte", async () => {
    writeFixture("process.stdout.write('x'.repeat(1_048_577)); setInterval(() => undefined, 1_000);");
    const run = createRunner();

    await expect(run(commandInput())).rejects.toMatchObject({ kind: "output_limit" });
  });
});

function createRunner(extraEnvironment: NodeJS.ProcessEnv = {}) {
  return createProviderCommandRunner({
    environment: {
      PATH: `${tempDir}${path.delimiter}${process.env.PATH ?? ""}`,
      HOME: tempDir,
      ...extraEnvironment
    }
  });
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

function writeFixture(source: string): void {
  const fixturePath = path.join(tempDir, "codex");
  fs.writeFileSync(fixturePath, `#!/usr/bin/env node\n${source}\n`, { mode: 0o755 });
}
