import {
  spawn,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
  type SpawnOptions
} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { SkillSandboxProfileInput } from "./skillSandboxProfile";
import { buildSkillSandboxProfile } from "./skillSandboxProfile";

export const SKILL_SCRIPT_OUTPUT_LIMIT_BYTES = 1_048_576;
export const SKILL_SCRIPT_DEFAULT_TIMEOUT_MS = 30_000;
const SANDBOX_EXECUTABLE = "/usr/bin/sandbox-exec";
const FORCE_KILL_DELAY_MS = 2_000;
const GROUP_CHECK_DELAY_MS = 5;
const SKILL_SCRIPT_ENVIRONMENT = {
  PATH: "/usr/bin:/bin",
  HOME: "/var/empty",
  LANG: "en_US.UTF-8"
} as const;

export interface RunSkillScriptInput extends SkillSandboxProfileInput {
  stdin: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type SkillScriptRunner = (
  input: RunSkillScriptInput
) => Promise<{ stdout: string; stderr: string }>;

interface SandboxSpawnOptions extends SpawnOptions {
  cwd: string;
  detached: true;
  env: typeof SKILL_SCRIPT_ENVIRONMENT;
  shell: false;
  stdio: ["pipe", "pipe", "pipe", number];
}

type SpawnImpl = (
  command: typeof SANDBOX_EXECUTABLE,
  args: readonly string[],
  options: SandboxSpawnOptions
) => ChildProcess;

export interface SkillScriptRunnerOptions {
  forceKillDelayMs?: number;
  sandboxExists?: () => boolean;
  spawnImpl?: SpawnImpl;
}

interface PathIdentity {
  originalPath: string;
  canonicalPath: string;
  device: number;
  inode: number;
  symlinkMessage: string;
}

type TerminationReason = "cancelled" | "failed" | "output_limit" | "timeout";

export function createSkillScriptRunner(
  options: SkillScriptRunnerOptions = {}
): SkillScriptRunner {
  const forceKillDelayMs = options.forceKillDelayMs ?? FORCE_KILL_DELAY_MS;
  const sandboxExists = options.sandboxExists ?? (() => fs.existsSync(SANDBOX_EXECUTABLE));
  const spawnImpl: SpawnImpl = options.spawnImpl
    ?? ((command, args, spawnOptions) => spawn(command, [...args], spawnOptions));
  if (!Number.isInteger(forceKillDelayMs) || forceKillDelayMs < 1) {
    throw new Error("Skill 脚本执行失败");
  }
  return (input) => runScript(input, forceKillDelayMs, sandboxExists, spawnImpl);
}

export const runSkillScript = createSkillScriptRunner();

function runScript(
  input: RunSkillScriptInput,
  forceKillDelayMs: number,
  sandboxExists: () => boolean,
  spawnImpl: SpawnImpl
): Promise<{ stdout: string; stderr: string }> {
  if (input.signal?.aborted) return Promise.reject(scriptError("cancelled"));
  if (!sandboxExists()) return Promise.reject(sandboxUnavailableError());

  const timeoutMs = input.timeoutMs ?? SKILL_SCRIPT_DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    return Promise.reject(scriptError("failed"));
  }

  let rootIdentities: PathIdentity[];
  let scriptIdentity: PathIdentity;
  let canonicalInput: SkillSandboxProfileInput;
  let profile: string;
  try {
    const projectRoot = captureIdentity(input.projectRoot, "项目目录不允许使用符号链接");
    const skillRoot = captureIdentity(
      input.skillRoot,
      "Skill 安装目录不允许使用符号链接"
    );
    scriptIdentity = captureIdentity(input.scriptPath, "Skill 脚本路径越界");
    const workingCopyPath = captureIdentity(
      input.workingCopyPath,
      "媒体工作副本不允许使用符号链接"
    );
    const mediaRoot = captureIdentity(
      path.join(projectRoot.canonicalPath, "media"),
      "媒体工作副本路径越界"
    );
    const trustedOutputRoot = input.outputDirectory === null
      ? null
      : captureIdentity(
        path.join(projectRoot.canonicalPath, "analysis", "skill-runs"),
        "Skill 输出目录越界"
      );
    const outputDirectory = input.outputDirectory === null
      ? null
      : captureIdentity(input.outputDirectory, "Skill 输出目录越界");
    if ((trustedOutputRoot !== null && !isStrictInside(projectRoot.canonicalPath, trustedOutputRoot.canonicalPath))
      || (outputDirectory !== null && !isStrictInside(projectRoot.canonicalPath, outputDirectory.canonicalPath))
      || (trustedOutputRoot !== null && outputDirectory !== null
        && !isStrictInside(trustedOutputRoot.canonicalPath, outputDirectory.canonicalPath))) {
      throw new Error("Skill 输出目录越界");
    }
    rootIdentities = [projectRoot, skillRoot, mediaRoot, workingCopyPath];
    if (trustedOutputRoot !== null) rootIdentities.push(trustedOutputRoot);
    if (outputDirectory !== null) rootIdentities.push(outputDirectory);
    canonicalInput = {
      projectRoot: projectRoot.canonicalPath,
      skillRoot: skillRoot.canonicalPath,
      scriptPath: scriptIdentity.canonicalPath,
      workingCopyPath: workingCopyPath.canonicalPath,
      outputDirectory: outputDirectory?.canonicalPath ?? null,
      allowNetwork: input.allowNetwork
    };
    profile = buildSkillSandboxProfile(canonicalInput);
    for (const identity of rootIdentities) revalidateIdentity(identity);
  } catch (error) {
    return Promise.reject(error);
  }

  let scriptFd: number;
  try {
    scriptFd = openVerifiedScript(scriptIdentity);
  } catch (error) {
    return Promise.reject(error);
  }

  return new Promise((resolve, reject) => {
    let spawnedChild: ChildProcess;
    try {
      spawnedChild = spawnImpl(
        SANDBOX_EXECUTABLE,
        ["-p", profile, "/bin/sh", "/dev/fd/3"],
        {
          cwd: canonicalInput.skillRoot,
          detached: true,
          env: SKILL_SCRIPT_ENVIRONMENT,
          shell: false,
          stdio: ["pipe", "pipe", "pipe", scriptFd]
        }
      );
    } catch {
      fs.closeSync(scriptFd);
      reject(scriptError("failed"));
      return;
    }
    fs.closeSync(scriptFd);
    if (!hasPipedStdio(spawnedChild)) {
      spawnedChild.kill("SIGKILL");
      reject(scriptError("failed"));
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
          reject(scriptError(terminationReason));
          return;
        }
        if (exitCode !== 0) {
          reject(scriptError("failed"));
          return;
        }
        resolve({
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: Buffer.concat(stderrChunks).toString("utf8")
        });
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
    const isGroupAlive = () => signalGroup(0);
    const checkGroup = () => {
      if (!isGroupAlive()) {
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
      }, forceKillDelayMs);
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
    const timeoutTimer = setTimeout(() => terminate("timeout"), timeoutMs);
    timeoutTimer.unref();
    const onOutput = (target: Buffer[], chunk: Buffer) => {
      if (terminationReason !== null || settled) return;
      outputBytes += chunk.length;
      if (outputBytes > SKILL_SCRIPT_OUTPUT_LIMIT_BYTES) {
        terminate("output_limit");
        return;
      }
      target.push(chunk);
    };
    const onStdout = (chunk: Buffer) => onOutput(stdoutChunks, chunk);
    const onStderr = (chunk: Buffer) => onOutput(stderrChunks, chunk);
    const onStdinError = () => terminate("failed");
    const onChildError = (error: NodeJS.ErrnoException) => {
      finish(() => reject(error.code === "ENOENT" ? sandboxUnavailableError() : scriptError("failed")));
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

function captureIdentity(originalPath: string, symlinkMessage: string): PathIdentity {
  try {
    if (fs.lstatSync(originalPath).isSymbolicLink()) throw new Error(symlinkMessage);
    const canonicalPath = fs.realpathSync(originalPath);
    const stats = fs.statSync(canonicalPath);
    return {
      originalPath,
      canonicalPath,
      device: stats.dev,
      inode: stats.ino,
      symlinkMessage
    };
  } catch {
    throw new Error(symlinkMessage);
  }
}

function revalidateIdentity(identity: PathIdentity): void {
  try {
    if (fs.lstatSync(identity.originalPath).isSymbolicLink()) {
      throw new Error(identity.symlinkMessage);
    }
    if (fs.realpathSync(identity.originalPath) !== identity.canonicalPath) {
      throw new Error(identity.symlinkMessage);
    }
    const stats = fs.statSync(identity.canonicalPath);
    if (stats.dev !== identity.device || stats.ino !== identity.inode) {
      throw new Error(identity.symlinkMessage);
    }
  } catch {
    throw new Error(identity.symlinkMessage);
  }
}

function isStrictInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function openVerifiedScript(identity: PathIdentity): number {
  revalidateIdentity(identity);
  const descriptor = fs.openSync(
    identity.canonicalPath,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
  );
  try {
    const stats = fs.fstatSync(descriptor);
    if (!stats.isFile() || stats.dev !== identity.device || stats.ino !== identity.inode) {
      throw new Error(identity.symlinkMessage);
    }
    return descriptor;
  } catch (error) {
    fs.closeSync(descriptor);
    throw error;
  }
}

function hasPipedStdio(child: ChildProcess): child is ChildProcessWithoutNullStreams {
  return child.stdin !== null && child.stdout !== null && child.stderr !== null;
}

function scriptError(reason: TerminationReason): Error {
  if (reason === "cancelled") return new Error("Skill 脚本执行已取消");
  if (reason === "timeout") return new Error("Skill 脚本执行超时");
  if (reason === "output_limit") return new Error("Skill 脚本输出超过 1 MB");
  return new Error("Skill 脚本执行失败");
}

function sandboxUnavailableError(): Error {
  return new Error("当前 macOS 无法提供 Skill 脚本隔离，已阻止执行");
}
