import {
  spawn,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
  type SpawnOptions
} from "node:child_process";
import fs from "node:fs";
import { decodeSkillScriptOutputBytes } from "./skillScriptOutputDecoder";

export const SKILL_SANDBOX_EXECUTABLE = "/usr/bin/sandbox-exec";
const GROUP_CHECK_DELAY_MS = 5;
const SKILL_SCRIPT_ENVIRONMENT = {
  PATH: "/usr/bin:/bin",
  HOME: "/var/empty",
  LANG: "en_US.UTF-8"
} as const;

interface SandboxSpawnOptions extends SpawnOptions {
  cwd: string;
  detached: true;
  env: typeof SKILL_SCRIPT_ENVIRONMENT;
  shell: false;
  stdio: ["pipe", "pipe", "pipe", number];
}

export type SkillScriptSpawnImpl = (
  command: typeof SKILL_SANDBOX_EXECUTABLE,
  args: readonly string[],
  options: SandboxSpawnOptions
) => ChildProcess;

export const defaultSkillScriptSpawn: SkillScriptSpawnImpl = (
  command,
  args,
  options
) => spawn(command, [...args], options);

type TerminationReason = "cancelled" | "failed" | "output_limit" | "timeout";

export interface RunSandboxedSkillChildInput {
  cwd: string;
  forceKillDelayMs: number;
  outputLimitBytes: number;
  profile: string;
  scriptFd: number;
  signal?: AbortSignal;
  spawnImpl: SkillScriptSpawnImpl;
  stdin: string;
  timeoutMs: number;
}

export function runSandboxedSkillChild(
  input: RunSandboxedSkillChildInput
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let spawnedChild: ChildProcess;
    try {
      spawnedChild = input.spawnImpl(
        SKILL_SANDBOX_EXECUTABLE,
        ["-p", input.profile, "/bin/sh", "/dev/fd/3"],
        {
          cwd: input.cwd,
          detached: true,
          env: SKILL_SCRIPT_ENVIRONMENT,
          shell: false,
          stdio: ["pipe", "pipe", "pipe", input.scriptFd]
        }
      );
    } catch {
      fs.closeSync(input.scriptFd);
      reject(skillScriptError("failed"));
      return;
    }
    fs.closeSync(input.scriptFd);
    if (!hasPipedStdio(spawnedChild)) {
      spawnedChild.kill("SIGKILL");
      reject(skillScriptError("failed"));
      return;
    }

    const child = spawnedChild;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let outputBytes = 0;
    let terminationReason: TerminationReason | null = null;
    let exitCode: number | null = null;
    let exitObserved = false;
    let streamsClosed = false;
    let groupCleanupStarted = false;
    let groupCleanupDone = false;
    let forceKillTimer: ReturnType<typeof setTimeout> | null = null;
    let groupCheckTimer: ReturnType<typeof setTimeout> | null = null;
    let settled = false;

    const cleanup = () => {
      clearTimeout(timeoutTimer);
      if (forceKillTimer !== null) clearTimeout(forceKillTimer);
      if (groupCheckTimer !== null) clearTimeout(groupCheckTimer);
      input.signal?.removeEventListener("abort", onAbort);
      child.removeListener("error", onChildError);
      child.removeListener("exit", onExit);
      child.removeListener("close", onClose);
      child.stdin.removeListener("error", onStdinError);
      child.stdout.removeListener("data", onStdout);
      child.stderr.removeListener("data", onStderr);
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const maybeFinish = () => {
      if (!exitObserved || !streamsClosed || !groupCleanupDone || settled) return;
      finish(() => {
        if (terminationReason !== null) {
          reject(skillScriptError(terminationReason));
          return;
        }
        if (exitCode !== 0) {
          reject(skillScriptError("failed"));
          return;
        }
        try {
          resolve(decodeSkillScriptOutputBytes(stdoutChunks, stderrChunks));
        } catch {
          reject(skillScriptError("failed"));
        }
      });
    };
    const signalGroup = (signal: NodeJS.Signals | 0): boolean => {
      if (child.pid === undefined) return false;
      try {
        process.kill(-child.pid, signal);
        return true;
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === "EPERM";
      }
    };
    const checkGroup = () => {
      if (!signalGroup(0)) {
        groupCleanupDone = true;
        if (forceKillTimer !== null) clearTimeout(forceKillTimer);
        maybeFinish();
        return;
      }
      groupCheckTimer = setTimeout(checkGroup, GROUP_CHECK_DELAY_MS);
      groupCheckTimer.unref();
    };
    const startGroupCleanup = () => {
      if (groupCleanupStarted) return;
      groupCleanupStarted = true;
      if (!signalGroup("SIGTERM")) {
        groupCleanupDone = true;
        maybeFinish();
        return;
      }
      forceKillTimer = setTimeout(() => {
        signalGroup("SIGKILL");
      }, input.forceKillDelayMs);
      forceKillTimer.unref();
      groupCheckTimer = setTimeout(checkGroup, GROUP_CHECK_DELAY_MS);
      groupCheckTimer.unref();
    };
    const terminate = (reason: TerminationReason) => {
      if (terminationReason !== null || settled) return;
      terminationReason = reason;
      startGroupCleanup();
    };
    const onAbort = () => terminate("cancelled");
    const timeoutTimer = setTimeout(() => terminate("timeout"), input.timeoutMs);
    timeoutTimer.unref();
    const onOutput = (target: Buffer[], chunk: Buffer) => {
      if (terminationReason !== null || settled) return;
      outputBytes += chunk.length;
      if (outputBytes > input.outputLimitBytes) {
        terminate("output_limit");
        return;
      }
      target.push(chunk);
    };
    const onStdout = (chunk: Buffer) => onOutput(stdoutChunks, chunk);
    const onStderr = (chunk: Buffer) => onOutput(stderrChunks, chunk);
    const onStdinError = () => terminate("failed");
    const onChildError = (error: NodeJS.ErrnoException) => {
      finish(() => reject(error.code === "ENOENT"
        ? sandboxUnavailableError()
        : skillScriptError("failed")));
    };
    const onExit = (code: number | null) => {
      exitObserved = true;
      exitCode = code;
      startGroupCleanup();
      maybeFinish();
    };
    const onClose = () => {
      streamsClosed = true;
      maybeFinish();
    };

    child.stdout.on("data", onStdout);
    child.stderr.on("data", onStderr);
    child.stdin.once("error", onStdinError);
    child.once("error", onChildError);
    child.once("exit", onExit);
    child.once("close", onClose);
    input.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdin.end(input.stdin);
  });
}

export function skillScriptError(reason: TerminationReason): Error {
  if (reason === "cancelled") return new Error("Skill 脚本执行已取消");
  if (reason === "timeout") return new Error("Skill 脚本执行超时");
  if (reason === "output_limit") return new Error("Skill 脚本输出超过 1 MB");
  return new Error("Skill 脚本执行失败");
}

export function sandboxUnavailableError(): Error {
  return new Error("当前 macOS 无法提供 Skill 脚本隔离，已阻止执行");
}

function hasPipedStdio(child: ChildProcess): child is ChildProcessWithoutNullStreams {
  return child.stdin !== null && child.stdout !== null && child.stderr !== null;
}
