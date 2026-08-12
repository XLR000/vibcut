import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createSkillScriptRunner,
  type RunSkillScriptInput
} from "./skillScriptRunner";

const describeOnMac = process.platform === "darwin" ? describe : describe.skip;

let tempRoot: string;
let skillRoot: string;
let scriptPath: string;
let workingCopyPath: string;
let outputDirectory: string;

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-script-runner-"));
  skillRoot = path.join(tempRoot, "skill");
  scriptPath = path.join(skillRoot, "scripts", "analyze.sh");
  workingCopyPath = path.join(tempRoot, "media", "working-copy.mp4");
  outputDirectory = path.join(tempRoot, "output");
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  fs.mkdirSync(path.dirname(workingCopyPath), { recursive: true });
  fs.mkdirSync(outputDirectory, { recursive: true });
  fs.writeFileSync(workingCopyPath, "media");
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describeOnMac("Skill script runner with the real macOS sandbox", () => {
  it("delivers stdin and captures stdout and stderr without inheriting process.env", async () => {
    const inheritedSecret = "must-not-reach-skill";
    process.env.VIBCUT_RUNNER_SECRET = inheritedSecret;
    writeScript(`
input=$(/bin/cat)
[ "$input" = '{"request":"ok"}' ]
[ -z "\${VIBCUT_RUNNER_SECRET+x}" ]
printf '%s' '{"schemaVersion":1,"analysisContext":"executed"}'
printf '%s' 'diagnostic' >&2
`);

    try {
      await expect(createSkillScriptRunner()(validInput({ stdin: '{"request":"ok"}' })))
        .resolves.toEqual({
          stdout: '{"schemaVersion":1,"analysisContext":"executed"}',
          stderr: "diagnostic"
        });
    } finally {
      delete process.env.VIBCUT_RUNNER_SECRET;
    }
  });

  it("executes from canonical paths containing profile-special characters", async () => {
    const specialSkillRoot = path.join(tempRoot, "quoted \"line\nseparator\u2028skill");
    const specialScriptPath = path.join(specialSkillRoot, "scripts", "analyze.sh");
    fs.mkdirSync(path.dirname(specialScriptPath), { recursive: true });
    fs.writeFileSync(specialScriptPath, "#!/bin/sh\nprintf '%s' 'escaped'\n");

    await expect(createSkillScriptRunner()(validInput({
      skillRoot: specialSkillRoot,
      scriptPath: specialScriptPath
    }))).resolves.toEqual({ stdout: "escaped", stderr: "" });
  });

  it("denies reading a path outside the approved Skill and media paths", async () => {
    const outsidePath = path.join(tempRoot, "private.txt");
    fs.writeFileSync(outsidePath, "secret");
    writeScript(`/bin/cat ${shellLiteral(outsidePath)} >/dev/null\n`);

    await expect(createSkillScriptRunner()(validInput()))
      .rejects.toThrow("Skill 脚本执行失败");
  });

  it("allows writes only inside the approved output directory", async () => {
    const resultPath = path.join(outputDirectory, "result.txt");
    writeScript(`printf '%s' 'ok' > ${shellLiteral(resultPath)}\n`);

    await expect(createSkillScriptRunner()(validInput({ outputDirectory })))
      .resolves.toEqual({ stdout: "", stderr: "" });
    expect(fs.readFileSync(resultPath, "utf8")).toBe("ok");
  });

  it("denies writes outside the approved output directory", async () => {
    const outsidePath = path.join(tempRoot, "outside-result.txt");
    writeScript(`printf '%s' 'no' > ${shellLiteral(outsidePath)}\n`);

    await expect(createSkillScriptRunner()(validInput({ outputDirectory })))
      .rejects.toThrow("Skill 脚本执行失败");
    expect(fs.existsSync(outsidePath)).toBe(false);
  });

  it("denies network access by default", async () => {
    const server = net.createServer((socket) => socket.destroy());
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("TCP fixture did not bind");
    writeScript(`/usr/bin/nc -w 1 127.0.0.1 ${address.port}\n`);

    try {
      await expect(createSkillScriptRunner()(validInput({ allowNetwork: true })))
        .resolves.toEqual({ stdout: "", stderr: "" });
      await expect(createSkillScriptRunner()(validInput({ allowNetwork: false })))
        .rejects.toThrow("Skill 脚本执行失败");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  });

  it("rejects a non-zero exit without exposing process diagnostics", async () => {
    const secret = "private-script-diagnostic";
    writeScript(`printf '%s' ${shellLiteral(secret)} >&2\nexit 7\n`);

    const error = await createSkillScriptRunner()(validInput()).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Skill 脚本执行失败");
    expect(JSON.stringify(error)).not.toContain(secret);
  });

  it("fails closed when sandbox-exec is missing", async () => {
    writeScript("exit 0\n");
    const run = createSkillScriptRunner({
      sandboxExecutable: path.join(tempRoot, "missing-sandbox-exec")
    });

    await expect(run(validInput())).rejects.toThrow(
      "当前 macOS 无法提供 Skill 脚本隔离，已阻止执行"
    );
  });

  it("fails closed when spawning sandbox-exec errors", async () => {
    writeScript("exit 0\n");
    const unusableSandbox = path.join(tempRoot, "sandbox-exec");
    fs.writeFileSync(unusableSandbox, "not executable");
    fs.chmodSync(unusableSandbox, 0o600);

    await expect(createSkillScriptRunner({ sandboxExecutable: unusableSandbox })(validInput()))
      .rejects.toThrow("Skill 脚本执行失败");
  });

  it("times out and terminates a long-running script", async () => {
    writeScript("while :; do :; done\n");

    await expect(createSkillScriptRunner()(validInput({ timeoutMs: 25 })))
      .rejects.toThrow("执行超时");
  });

  it("cancels and terminates a long-running script", async () => {
    writeScript("while :; do :; done\n");
    const controller = new AbortController();
    const operation = createSkillScriptRunner()(validInput({ signal: controller.signal }));

    controller.abort();

    await expect(operation).rejects.toThrow("Skill 脚本执行已取消");
  });

  it("rejects aggregate stdout and stderr above one megabyte", async () => {
    const chunk = "x".repeat(1_024);
    writeScript(`
i=0
while [ "$i" -lt 600 ]; do
  printf '%s' ${shellLiteral(chunk)}
  i=$((i + 1))
done
i=0
while [ "$i" -lt 425 ]; do
  printf '%s' ${shellLiteral(chunk)} >&2
  i=$((i + 1))
done
`);

    await expect(createSkillScriptRunner()(validInput()))
      .rejects.toThrow("输出超过 1 MB");
  });

  it("escalates from SIGTERM to SIGKILL when the script ignores termination", async () => {
    const pidPath = path.join(outputDirectory, "pid.txt");
    writeScript(`
trap '' TERM
printf '%s' "$$" > ${shellLiteral(pidPath)}
while :; do :; done
`);
    const controller = new AbortController();
    const operation = observe(createSkillScriptRunner({ forceKillDelayMs: 40 })(validInput({
      outputDirectory,
      signal: controller.signal
    })));
    let pid: number | null = null;

    try {
      await waitFor(() => fs.existsSync(pidPath), "resistant fixture to start");
      pid = Number(fs.readFileSync(pidPath, "utf8"));
      controller.abort();

      await expect(operation).resolves.toMatchObject({
        status: "rejected",
        reason: { message: "Skill 脚本执行已取消" }
      });
      await waitFor(() => !isProcessAlive(pid!), "resistant fixture to receive SIGKILL");
    } finally {
      controller.abort();
      if (pid !== null && isProcessAlive(pid)) process.kill(pid, "SIGKILL");
      await operation;
    }
  });
});

function validInput(overrides: Partial<RunSkillScriptInput> = {}): RunSkillScriptInput {
  return {
    skillRoot,
    scriptPath,
    workingCopyPath,
    outputDirectory: null,
    allowNetwork: false,
    stdin: "{}",
    ...overrides
  };
}

function writeScript(body: string): void {
  fs.writeFileSync(scriptPath, `#!/bin/sh\nset -eu\n${body}`);
}

function shellLiteral(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

async function observe<T>(operation: Promise<T>): Promise<
  { status: "fulfilled"; value: T } | { status: "rejected"; reason: unknown }
> {
  try {
    return { status: "fulfilled", value: await operation };
  } catch (reason) {
    return { status: "rejected", reason };
  }
}

async function waitFor(predicate: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
