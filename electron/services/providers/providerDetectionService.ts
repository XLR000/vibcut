import os from "node:os";
import {
  runProviderCommand,
  type ProviderCommandRunner,
  ProviderCommandError
} from "./providerCommandRunner";

const DETECTION_TIMEOUT_MS = 5_000;

export interface CliProviderStatus {
  status: "connected" | "not_configured" | "unavailable" | "error";
}

export interface ProviderDetectionServiceOptions {
  runCommand?: ProviderCommandRunner;
  cwd?: string;
}

export class ProviderDetectionService {
  private readonly runCommand: ProviderCommandRunner;
  private readonly cwd: string;

  constructor(options: ProviderDetectionServiceOptions = {}) {
    this.runCommand = options.runCommand ?? runProviderCommand;
    this.cwd = options.cwd ?? os.tmpdir();
  }

  async detectCodex(): Promise<CliProviderStatus> {
    return this.detect("codex", ["login", "status"]);
  }

  async detectClaudeCode(): Promise<CliProviderStatus> {
    return this.detect("claude", ["auth", "status"]);
  }

  private async detect(
    command: "codex" | "claude",
    args: readonly string[]
  ): Promise<CliProviderStatus> {
    try {
      await this.runCommand({
        command,
        args,
        cwd: this.cwd,
        timeoutMs: DETECTION_TIMEOUT_MS
      });
      return { status: "connected" };
    } catch (error) {
      if (!(error instanceof ProviderCommandError)) return { status: "error" };
      if (error.kind === "unavailable") return { status: "unavailable" };
      if (command === "claude" && error.reason === "unsupported_command") return { status: "error" };
      if (error.kind === "failed") return { status: "not_configured" };
      return { status: "error" };
    }
  }
}

const defaultProviderDetectionService = new ProviderDetectionService();

export function detectCodex(): Promise<CliProviderStatus> {
  return defaultProviderDetectionService.detectCodex();
}

export function detectClaudeCode(): Promise<CliProviderStatus> {
  return defaultProviderDetectionService.detectClaudeCode();
}
