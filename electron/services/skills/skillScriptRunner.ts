import fs from "node:fs";
import type { SkillSandboxProfileInput } from "./skillSandboxProfile";
import {
  defaultSkillScriptSpawn,
  runSandboxedSkillChild,
  sandboxUnavailableError,
  SKILL_SANDBOX_EXECUTABLE,
  skillScriptError,
  type SkillScriptSpawnImpl
} from "./skillScriptChildLifecycle";
import { openVerifiedSkillScriptHandle } from "./verifiedSkillScriptHandle";

export const SKILL_SCRIPT_OUTPUT_LIMIT_BYTES = 1_048_576;
export const SKILL_SCRIPT_DEFAULT_TIMEOUT_MS = 30_000;
const FORCE_KILL_DELAY_MS = 2_000;

export interface RunSkillScriptInput extends SkillSandboxProfileInput {
  stdin: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type SkillScriptRunner = (
  input: RunSkillScriptInput
) => Promise<{ stdout: string; stderr: string }>;

export interface SkillScriptRunnerOptions {
  forceKillDelayMs?: number;
  sandboxExists?: () => boolean;
  spawnImpl?: SkillScriptSpawnImpl;
}

export function createSkillScriptRunner(
  options: SkillScriptRunnerOptions = {}
): SkillScriptRunner {
  const forceKillDelayMs = options.forceKillDelayMs ?? FORCE_KILL_DELAY_MS;
  const sandboxExists = options.sandboxExists
    ?? (() => fs.existsSync(SKILL_SANDBOX_EXECUTABLE));
  const spawnImpl = options.spawnImpl ?? defaultSkillScriptSpawn;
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
  spawnImpl: SkillScriptSpawnImpl
): Promise<{ stdout: string; stderr: string }> {
  if (input.signal?.aborted) return Promise.reject(skillScriptError("cancelled"));
  if (!sandboxExists()) return Promise.reject(sandboxUnavailableError());

  const timeoutMs = input.timeoutMs ?? SKILL_SCRIPT_DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    return Promise.reject(skillScriptError("failed"));
  }

  try {
    const handle = openVerifiedSkillScriptHandle(input);
    return runSandboxedSkillChild({
      cwd: handle.canonicalInput.skillRoot,
      forceKillDelayMs,
      outputLimitBytes: SKILL_SCRIPT_OUTPUT_LIMIT_BYTES,
      profile: handle.profile,
      scriptFd: handle.scriptFd,
      signal: input.signal,
      spawnImpl,
      stdin: input.stdin,
      timeoutMs
    });
  } catch (error) {
    return Promise.reject(error);
  }
}
