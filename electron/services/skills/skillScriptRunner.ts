import { spawn } from "node:child_process";
import fs from "node:fs";
import type { SkillSandboxProfileInput } from "./skillSandboxProfile";
import { buildSkillSandboxProfile } from "./skillSandboxProfile";

export const SKILL_SCRIPT_OUTPUT_LIMIT_BYTES = 1_048_576;
export const SKILL_SCRIPT_DEFAULT_TIMEOUT_MS = 30_000;
const SANDBOX_EXECUTABLE = "/usr/bin/sandbox-exec";
const FORCE_KILL_DELAY_MS = 2_000;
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

export interface SkillScriptRunnerOptions {
  sandboxExecutable?: string;
  forceKillDelayMs?: number;
}

type TerminationReason = "cancelled" | "failed" | "output_limit" | "timeout";

export function createSkillScriptRunner(
  options: SkillScriptRunnerOptions = {}
): SkillScriptRunner {
  const sandboxExecutable = options.sandboxExecutable ?? SANDBOX_EXECUTABLE;
  const forceKillDelayMs = options.forceKillDelayMs ?? FORCE_KILL_DELAY_MS;
  if (!Number.isInteger(forceKillDelayMs) || forceKillDelayMs < 1) {
    throw new Error("Skill 脚本执行失败");
  }
  return (input) => runScript(input, sandboxExecutable, forceKillDelayMs);
}

export const runSkillScript = createSkillScriptRunner();

function runScript(
  input: RunSkillScriptInput,
  sandboxExecutable: string,
  forceKillDelayMs: number
): Promise<{ stdout: string; stderr: string }> {
  if (input.signal?.aborted) return Promise.reject(scriptError("cancelled"));
  if (!fs.existsSync(sandboxExecutable)) return Promise.reject(sandboxUnavailableError());

  const timeoutMs = input.timeoutMs ?? SKILL_SCRIPT_DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    return Promise.reject(scriptError("failed"));
  }

  let profile: string;
  let canonicalSkillRoot: string;
  let canonicalScriptPath: string;
  try {
    canonicalSkillRoot = fs.realpathSync(input.skillRoot);
    canonicalScriptPath = fs.realpathSync(input.scriptPath);
    profile = buildSkillSandboxProfile(input);
  } catch (error) {
    return Promise.reject(error);
  }

  return new Promise((resolve, reject) => {
    const child = spawn(
      sandboxExecutable,
      ["-p", profile, "/bin/sh", canonicalScriptPath],
      {
        cwd: canonicalSkillRoot,
        env: SKILL_SCRIPT_ENVIRONMENT,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"]
      }
    );
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let outputBytes = 0;
    let terminationReason: TerminationReason | null = null;
    let forceKillTimer: ReturnType<typeof setTimeout> | null = null;
    let settled = false;

    const cleanup = () => {
      clearTimeout(timeoutTimer);
      if (forceKillTimer !== null) clearTimeout(forceKillTimer);
      input.signal?.removeEventListener("abort", onAbort);
      child.removeListener("error", onChildError);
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
    const terminate = (reason: TerminationReason) => {
      if (terminationReason !== null || settled) return;
      terminationReason = reason;
      try {
        child.kill("SIGTERM");
      } catch {
        // The close/error event remains the single settlement path.
      }
      forceKillTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // The process may have exited between the timer and kill call.
        }
      }, forceKillDelayMs);
      forceKillTimer.unref();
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
    const onClose = (code: number | null) => {
      finish(() => {
        if (terminationReason !== null) {
          reject(scriptError(terminationReason));
          return;
        }
        if (code !== 0) {
          reject(scriptError("failed"));
          return;
        }
        resolve({
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: Buffer.concat(stderrChunks).toString("utf8")
        });
      });
    };

    child.stdout.on("data", onStdout);
    child.stderr.on("data", onStderr);
    child.stdin.once("error", onStdinError);
    child.once("error", onChildError);
    child.once("close", onClose);
    input.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdin.end(input.stdin);
  });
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
