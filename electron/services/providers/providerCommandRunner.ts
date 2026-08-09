import { spawn } from "node:child_process";
import path from "node:path";

export const PROVIDER_COMMAND_OUTPUT_LIMIT_BYTES = 1_048_576;
export const PROVIDER_COMMAND_MAX_TIMEOUT_MS = 60_000;
const FORCE_KILL_DELAY_MS = 2_000;
const ERROR_OUTPUT_LIMIT_CHARS = 4_000;

export type ProviderCommandName = "codex" | "claude";
export type ProviderCommandFailureKind =
  | "cancelled"
  | "failed"
  | "output_limit"
  | "timeout"
  | "unavailable";

export interface CommandInput {
  command: ProviderCommandName;
  args: readonly string[];
  cwd: string;
  stdin?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface CommandResult {
  exitCode: 0;
  stdout: string;
  stderr: string;
}

export interface ProviderCommandRunnerOptions {
  environment?: NodeJS.ProcessEnv;
}

export class ProviderCommandError extends Error {
  constructor(
    readonly kind: ProviderCommandFailureKind,
    message: string
  ) {
    super(message);
    this.name = "ProviderCommandError";
  }
}

export type ProviderCommandRunner = (input: CommandInput) => Promise<CommandResult>;

export function createProviderCommandRunner(
  options: ProviderCommandRunnerOptions = {}
): ProviderCommandRunner {
  const environment = getMinimalEnvironment(options.environment ?? process.env);
  return (input) => runCommand(input, environment);
}

export const runProviderCommand = createProviderCommandRunner();

function runCommand(input: CommandInput, environment: NodeJS.ProcessEnv): Promise<CommandResult> {
  assertSafeInput(input);
  if (input.signal?.aborted) {
    return Promise.reject(new ProviderCommandError("cancelled", "Provider command cancelled"));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(input.command, [...input.args], {
      cwd: input.cwd,
      env: environment,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let outputBytes = 0;
    let failureKind: Exclude<ProviderCommandFailureKind, "failed" | "unavailable"> | null = null;
    let forceKillTimer: ReturnType<typeof setTimeout> | null = null;
    let settled = false;

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const cleanup = () => {
      clearTimeout(timeoutTimer);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      input.signal?.removeEventListener("abort", onAbort);
      child.removeListener("error", onChildError);
      child.removeListener("close", onClose);
    };
    const terminate = (kind: Exclude<ProviderCommandFailureKind, "failed" | "unavailable">) => {
      if (failureKind || settled) return;
      failureKind = kind;
      child.kill("SIGTERM");
      forceKillTimer = setTimeout(() => child.kill("SIGKILL"), FORCE_KILL_DELAY_MS);
      forceKillTimer.unref();
    };
    const onAbort = () => terminate("cancelled");
    const timeoutTimer = setTimeout(() => terminate("timeout"), input.timeoutMs);
    timeoutTimer.unref();
    const onOutput = (target: Buffer[], chunk: Buffer) => {
      if (failureKind || settled) return;
      outputBytes += chunk.length;
      if (outputBytes > PROVIDER_COMMAND_OUTPUT_LIMIT_BYTES) {
        terminate("output_limit");
        return;
      }
      target.push(chunk);
    };
    const onChildError = (error: NodeJS.ErrnoException) => {
      const kind: ProviderCommandFailureKind = error.code === "ENOENT" ? "unavailable" : "failed";
      finish(() => {
        reject(new ProviderCommandError(kind, getStartErrorMessage(kind)));
      });
    };
    const onClose = (code: number | null) => {
      finish(() => {
        if (failureKind) {
          reject(new ProviderCommandError(failureKind, getTerminationMessage(failureKind)));
          return;
        }
        if (code !== 0) {
          reject(new ProviderCommandError(
            "failed",
            getExitErrorMessage(Buffer.concat(stderrChunks).toString("utf8"), input.stdin)
          ));
          return;
        }
        resolve({
          exitCode: 0,
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: Buffer.concat(stderrChunks).toString("utf8")
        });
      });
    };

    child.stdout.on("data", (chunk: Buffer) => onOutput(stdoutChunks, chunk));
    child.stderr.on("data", (chunk: Buffer) => onOutput(stderrChunks, chunk));
    child.stdin.on("error", () => {
      if (!failureKind && !settled) terminate("cancelled");
    });
    child.once("error", onChildError);
    child.once("close", onClose);
    input.signal?.addEventListener("abort", onAbort, { once: true });
    if (input.stdin === undefined) child.stdin.end();
    else child.stdin.end(input.stdin);
  });
}

function assertSafeInput(input: CommandInput): void {
  if (!path.isAbsolute(input.cwd)) throw new Error("Provider command cwd must be absolute");
  if (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 1 || input.timeoutMs > PROVIDER_COMMAND_MAX_TIMEOUT_MS) {
    throw new Error(`Provider command timeout must be between 1 and ${PROVIDER_COMMAND_MAX_TIMEOUT_MS}ms`);
  }
  if (!isAllowedCommand(input.command, input.args)) {
    throw new Error("Provider command is not allowed");
  }
}

function isAllowedCommand(command: ProviderCommandName, args: readonly string[]): boolean {
  return (command === "codex" && args[0] === "login" && args[1] === "status" && args.length === 2) ||
    (command === "claude" && args[0] === "auth" && args[1] === "status" && args.length === 2);
}

function getMinimalEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const minimal: NodeJS.ProcessEnv = {};
  for (const key of ["HOME", "LANG", "LC_ALL", "PATH", "TMPDIR"]) {
    const value = environment[key];
    if (value) minimal[key] = value;
  }
  return minimal;
}

function getStartErrorMessage(kind: ProviderCommandFailureKind): string {
  return kind === "unavailable" ? "Provider CLI is unavailable" : "Provider command could not start";
}

function getTerminationMessage(kind: Exclude<ProviderCommandFailureKind, "failed" | "unavailable">): string {
  if (kind === "cancelled") return "Provider command cancelled";
  if (kind === "timeout") return "Provider command timed out";
  return "Provider command output exceeded the allowed limit";
}

function getExitErrorMessage(stderr: string, stdin?: string): string {
  const details = redactErrorOutput(stderr, stdin);
  return details ? `Provider command failed: ${details}` : "Provider command failed";
}

function redactErrorOutput(value: string, stdin?: string): string {
  let redacted = value;
  if (stdin) redacted = redacted.split(stdin).join("[redacted input]");
  redacted = redacted
    .replace(/\b(?:api[_-]?key|token|password|secret)\s*[:=]\s*[^\s,;]+/giu, "$1=[redacted]")
    .replace(/\bBearer\s+[^\s,;]+/giu, "Bearer [redacted]")
    .replace(/\bsk-[A-Za-z0-9_-]+/gu, "[redacted credential]");
  return redacted.trim().slice(-ERROR_OUTPUT_LIMIT_CHARS);
}
