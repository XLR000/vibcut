import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProviderCommandFixture } from "../../../tests/helpers/providerCommandRunnerFixture";
import { ProviderCommandError } from "./providerCommandRunner";

let fixture: ProviderCommandFixture;

beforeEach(() => {
  fixture = new ProviderCommandFixture();
});

afterEach(async () => {
  await fixture.cleanup();
});

describe("provider command runner", () => {
  it("delivers stdin to an allowed provider command", async () => {
    fixture.writeFixture("process.stdin.on('data', (chunk) => process.stdout.write(chunk));");
    const run = fixture.createRunner();

    await expect(run(fixture.commandInput({ stdin: "transcript text" }))).resolves.toMatchObject({
      stdout: "transcript text",
      stderr: "",
      exitCode: 0
    });
  });

  it("terminates the child process when cancelled", async () => {
    fixture.writeFixture("setInterval(() => undefined, 1_000);");
    const run = fixture.createRunner();
    const controller = new AbortController();
    const operation = run(fixture.commandInput({ signal: controller.signal }));

    controller.abort();

    await expect(operation).rejects.toMatchObject({ kind: "cancelled" });
  });

  it("terminates the child process when its timeout expires", async () => {
    fixture.writeFixture("setInterval(() => undefined, 1_000);");
    const run = fixture.createRunner();

    await expect(run(fixture.commandInput({ timeoutMs: 20 })))
      .rejects.toMatchObject({ kind: "timeout" });
  });

  it("redacts stdin and credentials from a non-zero exit error", async () => {
    const prompt = "private transcript instruction";
    const credential = "private-credential-material";
    fixture.writeFixture(
      `process.stdin.on('data', (chunk) => process.stderr.write(\`prompt=\${chunk}; api_key=${credential}\\n\`)); process.stdin.on('end', () => process.exit(7));`
    );
    const run = fixture.createRunner();

    const error = await run(fixture.commandInput({ stdin: prompt })).catch((reason: unknown) => reason);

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
    fixture.writeFixture(
      `process.stdout.write(${JSON.stringify(stdout)}); process.stderr.write(${JSON.stringify(`${authorization}\n${bareValue}\n${stdin}`)}); process.exit(1);`
    );
    const run = fixture.createRunner();

    const error = await run(fixture.commandInput({ stdin })).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ProviderCommandError);
    const typedError = error as ProviderCommandError;
    const visibleErrorState = JSON.stringify({
      error: typedError,
      message: typedError.message,
      stack: typedError.stack,
      enumerable: Object.values(typedError)
    });

    expect(typedError.message).toBe("Provider command failed");
    expect(typedError.message.length).toBeLessThanOrEqual(4_000);
    for (const value of [authorization, bareValue, stdin, stdout]) {
      expect(typedError.message).not.toContain(value);
      expect(visibleErrorState).not.toContain(value);
    }
  });

  it("classifies an unsupported Claude auth command without preserving stderr", async () => {
    fixture.writeFixture("process.stderr.write('unknown command: auth'); process.exit(1);", "claude");
    const run = fixture.createRunner();

    const error = await run({
      command: "claude",
      args: ["auth", "status"],
      cwd: fixture.tempDir,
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
    fixture.writeFixture("process.stdout.write('x'.repeat(1_048_577)); setInterval(() => undefined, 1_000);");
    const run = fixture.createRunner();

    await expect(run(fixture.commandInput())).rejects.toMatchObject({ kind: "output_limit" });
  });
});
