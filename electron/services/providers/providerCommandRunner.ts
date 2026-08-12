import { spawn } from "node:child_process";
import path from "node:path";

export const PROVIDER_COMMAND_OUTPUT_LIMIT_BYTES = 1_048_576;
export const PROVIDER_COMMAND_MAX_TIMEOUT_MS = 60_000;
const FORCE_KILL_DELAY_MS = 2_000;
const CLAUDE_ISOLATION_ENVIRONMENT = {
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
  CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  CLAUDE_CODE_SKIP_PROMPT_HISTORY: "1"
} as const;

export type ProviderCommandName = "codex" | "claude";
export type ProviderCommandFailureKind =
  | "cancelled"
  | "failed"
  | "output_limit"
  | "timeout"
  | "unavailable";
export type ProviderCommandFailureReason = "nonzero_exit" | "unsupported_command";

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
  forceKillDelayMs?: number;
}

export class ProviderCommandError extends Error {
  readonly reason: ProviderCommandFailureReason | undefined;

  constructor(readonly kind: ProviderCommandFailureKind, reason?: unknown) {
    super(getProviderCommandErrorMessage(kind));
    this.name = "ProviderCommandError";
    this.reason = isProviderCommandFailureReason(reason) ? reason : undefined;
  }
}

export type ProviderCommandRunner = (input: CommandInput) => Promise<CommandResult>;

export function createProviderCommandRunner(
  options: ProviderCommandRunnerOptions = {}
): ProviderCommandRunner {
  const environment = getMinimalEnvironment(options.environment ?? process.env);
  const forceKillDelayMs = options.forceKillDelayMs ?? FORCE_KILL_DELAY_MS;
  if (!Number.isInteger(forceKillDelayMs) || forceKillDelayMs < 1) {
    throw new Error("Provider command force-kill delay must be a positive integer");
  }
  return (input) => runCommand(input, environment, forceKillDelayMs);
}

export const runProviderCommand = createProviderCommandRunner();

function runCommand(
  input: CommandInput,
  environment: NodeJS.ProcessEnv,
  forceKillDelayMs: number
): Promise<CommandResult> {
  assertSafeInput(input);
  if (input.signal?.aborted) {
    return Promise.reject(new ProviderCommandError("cancelled"));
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
      forceKillTimer = setTimeout(() => child.kill("SIGKILL"), forceKillDelayMs);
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
        reject(new ProviderCommandError(kind));
      });
    };
    const onClose = (code: number | null) => {
      finish(() => {
        if (failureKind) {
          reject(new ProviderCommandError(failureKind));
          return;
        }
        if (code !== 0) {
          reject(new ProviderCommandError("failed", getExitReason(input, stderrChunks)));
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
  if (!isAllowedCommand(input.command, input.args, input.cwd)) {
    throw new Error("Provider command is not allowed");
  }
}

function isAllowedCommand(
  command: ProviderCommandName,
  args: readonly string[],
  cwd: string
): boolean {
  return (command === "codex" && args[0] === "login" && args[1] === "status" && args.length === 2) ||
    (command === "codex" && isAllowedCodexAnalysis(args, cwd)) ||
    (command === "claude" && args[0] === "auth" && args[1] === "status" && args.length === 2) ||
    (command === "claude" && isAllowedClaudeAnalysis(args));
}

function isAllowedCodexAnalysis(args: readonly string[], cwd: string): boolean {
  if (args.length !== 9) return false;
  const schemaPath = args[7];
  return args[0] === "exec"
    && args[1] === "--ephemeral"
    && args[2] === "--sandbox"
    && args[3] === "read-only"
    && args[4] === "--ignore-rules"
    && args[5] === "--skip-git-repo-check"
    && args[6] === "--output-schema"
    && schemaPath === path.join(cwd, "model-detections.schema.json")
    && args[8] === "-";
}

function isAllowedClaudeAnalysis(args: readonly string[]): boolean {
  return args.length === 15
    && args[0] === "-p"
    && args[1] === "--output-format"
    && args[2] === "json"
    && args[3] === "--permission-mode"
    && args[4] === "plan"
    && args[5] === "--max-turns"
    && args[6] === "1"
    && args[7] === "--setting-sources"
    && args[8] === ""
    && args[9] === "--strict-mcp-config"
    && args[10] === "--mcp-config"
    && args[11] === '{"mcpServers":{}}'
    && args[12] === "--tools"
    && args[13] === ""
    && args[14] === "--no-session-persistence";
}

function getMinimalEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const minimal: NodeJS.ProcessEnv = {};
  for (const key of ["HOME", "LANG", "LC_ALL", "PATH", "TMPDIR"]) {
    const value = environment[key];
    if (value) minimal[key] = value;
  }
  return { ...minimal, ...CLAUDE_ISOLATION_ENVIRONMENT };
}

function getProviderCommandErrorMessage(kind: ProviderCommandFailureKind): string {
  if (kind === "unavailable") return "Provider CLI is unavailable";
  if (kind === "cancelled") return "Provider command cancelled";
  if (kind === "timeout") return "Provider command timed out";
  if (kind === "output_limit") return "Provider command output exceeded the allowed limit";
  return "Provider command failed";
}

function isProviderCommandFailureReason(value: unknown): value is ProviderCommandFailureReason {
  return value === "nonzero_exit" || value === "unsupported_command";
}

function getExitReason(input: CommandInput, stderrChunks: Buffer[]): ProviderCommandFailureReason {
  if (input.command !== "claude") return "nonzero_exit";
  const stderr = Buffer.concat(stderrChunks).toString("utf8");
  return /\b(?:unknown|unrecognized|unsupported|invalid)\s+(?:sub)?command\b|\bno such command\b/iu.test(stderr)
    ? "unsupported_command"
    : "nonzero_exit";
}
