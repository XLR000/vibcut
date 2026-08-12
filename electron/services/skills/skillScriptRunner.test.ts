import fs from "node:fs";
import { spawn } from "node:child_process";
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
let projectRoot: string;
let skillRoot: string;
let scriptPath: string;
let workingCopyPath: string;
let outputDirectory: string;

beforeEach(() => {
  tempRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-script-runner-")));
  projectRoot = path.join(tempRoot, "project");
  skillRoot = path.join(tempRoot, "installed-skill");
  scriptPath = path.join(skillRoot, "scripts", "analyze.sh");
  workingCopyPath = path.join(projectRoot, "media", "working-copy.mp4");
  const outputRoot = path.join(projectRoot, "analysis", "skill-runs");
  outputDirectory = path.join(outputRoot, "invocation-1");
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
    const inheritedCanary = "must-not-reach-skill";
    process.env.VIBCUT_RUNNER_CANARY = inheritedCanary;
    writeScript(`
input=$(/bin/cat)
[ "$input" = '{"request":"ok"}' ]
[ -z "\${VIBCUT_RUNNER_CANARY+x}" ]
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
      delete process.env.VIBCUT_RUNNER_CANARY;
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

  it("allows approved media metadata but denies metadata for a known external fixture", async () => {
    const outsidePath = path.join(tempRoot, "known-external.txt");
    fs.writeFileSync(outsidePath, "exists");
    writeScript(`
/usr/bin/stat ${shellLiteral(workingCopyPath)} >/dev/null
if /usr/bin/stat ${shellLiteral(outsidePath)} >/dev/null 2>&1; then
  exit 9
fi
`);

    await expect(createSkillScriptRunner()(validInput()))
      .resolves.toEqual({ stdout: "", stderr: "" });
  });

  it("allows writes only inside the approved output directory", async () => {
    const resultPath = path.join(outputDirectory, "result.txt");
    writeScript(`printf '%s' 'ok' > ${shellLiteral(resultPath)}\n`);

    await expect(createSkillScriptRunner()(validInput({ outputDirectory })))
      .resolves.toEqual({ stdout: "", stderr: "" });
    expect(fs.readFileSync(resultPath, "utf8")).toBe("ok");
  });

  it.each([
    ["Skill root", () => path.join(skillRoot, "forbidden-result.txt")],
    ["Skill ancestor", () => path.join(skillRoot, "..", "forbidden-result.txt")],
    ["working-copy parent", () => path.join(path.dirname(workingCopyPath), "forbidden-result.txt")],
    ["arbitrary external directory", () => path.join(tempRoot, "external", "forbidden-result.txt")]
  ])("denies writes to %s", async (_label, getOutsidePath) => {
    const outsidePath = getOutsidePath();
    fs.mkdirSync(path.dirname(outsidePath), { recursive: true });
    writeScript(`printf '%s' 'no' > ${shellLiteral(outsidePath)}\n`);

    await expect(createSkillScriptRunner()(validInput({ outputDirectory })))
      .rejects.toThrow("Skill 脚本执行失败");
    expect(fs.existsSync(outsidePath)).toBe(false);
  });

  it("rejects an external project root and output directory", async () => {
    const externalProjectRoot = path.join(tempRoot, "external-project");
    const externalOutput = path.join(
      externalProjectRoot,
      "analysis",
      "skill-runs",
      "invocation-1"
    );
    fs.mkdirSync(externalOutput, { recursive: true });
    writeScript("exit 0\n");

    await expect(createSkillScriptRunner()(validInput({
      projectRoot: externalProjectRoot,
      outputDirectory: externalOutput
    }))).rejects.toThrow("媒体工作副本路径越界");
  });

  it("does not spawn when a trusted output root resolves outside the project", async () => {
    const outsideRoot = path.join(tempRoot, "outside");
    const outsideOutput = path.join(outsideRoot, "skill-runs", "invocation-1");
    fs.mkdirSync(outsideOutput, { recursive: true });
    fs.rmSync(path.join(projectRoot, "analysis"), { recursive: true });
    fs.symlinkSync(outsideRoot, path.join(projectRoot, "analysis"));
    writeScript("exit 0\n");
    let spawned = false;
    const run = createSkillScriptRunner({
      spawnImpl: () => {
        spawned = true;
        throw new Error("spawn must not run");
      }
    });

    await expect(run(validInput({ outputDirectory }))).rejects.toThrow("Skill 输出目录越界");
    expect(spawned).toBe(false);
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
    const diagnosticCanary = "runner-stderr-canary";
    writeScript(`printf '%s' ${shellLiteral(diagnosticCanary)} >&2\nexit 7\n`);

    const error = await createSkillScriptRunner()(validInput()).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Skill 脚本执行失败");
    expect(JSON.stringify(error)).not.toContain(diagnosticCanary);
  });

  it("rejects invalid UTF-8 bytes in stdout", async () => {
    writeScript(`
printf '%s' '{"schemaVersion":1,"analysisContext":"'
printf '\\377'
printf '%s' '"}'
`);

    await expect(createSkillScriptRunner()(validInput()))
      .rejects.toThrow("Skill 脚本执行失败");
  });

  it("replacement-decodes invalid UTF-8 in diagnostic stderr", async () => {
    writeScript(`
printf '%s' '{"schemaVersion":1,"analysisContext":"valid"}'
printf '\\377' >&2
`);

    await expect(createSkillScriptRunner()(validInput())).resolves.toEqual({
      stdout: '{"schemaVersion":1,"analysisContext":"valid"}',
      stderr: "�"
    });
  });

  it("fails closed when sandbox-exec is missing", async () => {
    writeScript("exit 0\n");
    const run = createSkillScriptRunner({
      sandboxExists: () => false
    });

    await expect(run(validInput())).rejects.toThrow(
      "当前 macOS 无法提供 Skill 脚本隔离，已阻止执行"
    );
  });

  it("fails closed when spawning sandbox-exec errors", async () => {
    writeScript("exit 0\n");
    const unusableSandbox = path.join(tempRoot, "unusable-sandbox");
    fs.writeFileSync(unusableSandbox, "not executable");
    fs.chmodSync(unusableSandbox, 0o600);
    let observedCommand = "";
    const run = createSkillScriptRunner({
      spawnImpl: (command, args, options) => {
        observedCommand = command;
        return spawn(unusableSandbox, args, options);
      }
    });

    await expect(run(validInput()))
      .rejects.toThrow("Skill 脚本执行失败");
    expect(observedCommand).toBe("/usr/bin/sandbox-exec");
  });

  it("executes the opened script fd when the entrypoint path is replaced before spawn", async () => {
    writeScript("printf '%s' 'original'\n");
    const openedScript = path.join(tempRoot, "opened-script.sh");
    let observedCommand = "";
    let observedArgs: readonly string[] = [];
    const run = createSkillScriptRunner({
      spawnImpl: (command, args, options) => {
        observedCommand = command;
        observedArgs = args;
        fs.renameSync(scriptPath, openedScript);
        fs.writeFileSync(scriptPath, "#!/bin/sh\nprintf '%s' 'replacement'\n");
        return spawn(command, args, options);
      }
    });

    await expect(run(validInput())).resolves.toEqual({ stdout: "original", stderr: "" });
    expect(observedCommand).toBe("/usr/bin/sandbox-exec");
    expect(observedArgs).toContain("/dev/fd/3");
    expect(observedArgs).not.toContain(scriptPath);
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

  it("kills TERM-ignoring descendants when cancellation closes the parent", async () => {
    const childPidPath = path.join(outputDirectory, "child-pid.txt");
    writeScript(`
(
  trap '' TERM
  while :; do :; done
) &
child_pid=$!
printf '%s' "$child_pid" > ${shellLiteral(childPidPath)}
while :; do :; done
`);
    const controller = new AbortController();
    const operation = observe(createSkillScriptRunner({ forceKillDelayMs: 40 })(validInput({
      outputDirectory,
      signal: controller.signal
    })));
    let childPid: number | null = null;

    try {
      await waitFor(() => fs.existsSync(childPidPath), "descendant fixture to start");
      childPid = Number(fs.readFileSync(childPidPath, "utf8"));
      controller.abort();
      await expect(operation).resolves.toMatchObject({
        status: "rejected",
        reason: { message: "Skill 脚本执行已取消" }
      });
      expect(isProcessAlive(childPid)).toBe(false);
    } finally {
      controller.abort();
      if (childPid !== null && isProcessAlive(childPid)) process.kill(childPid, "SIGKILL");
      await operation;
    }
  });

  it("kills surviving background descendants before resolving normal shell exit", async () => {
    const childPidPath = path.join(outputDirectory, "normal-child-pid.txt");
    writeScript(`
(
  trap '' TERM
  while :; do :; done
) >/dev/null 2>&1 &
printf '%s' "$!" > ${shellLiteral(childPidPath)}
exit 0
`);
    const operation = createSkillScriptRunner({ forceKillDelayMs: 40 })(validInput({
      outputDirectory
    }));
    let childPid: number | null = null;

    try {
      await waitFor(() => fs.existsSync(childPidPath), "normal-exit descendant to start");
      childPid = Number(fs.readFileSync(childPidPath, "utf8"));
      await expect(operation).resolves.toEqual({ stdout: "", stderr: "" });
      expect(isProcessAlive(childPid)).toBe(false);
    } finally {
      if (childPid !== null && isProcessAlive(childPid)) process.kill(childPid, "SIGKILL");
      await observe(operation);
    }
  });
});

function validInput(overrides: Partial<RunSkillScriptInput> = {}): RunSkillScriptInput {
  return {
    projectRoot,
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
