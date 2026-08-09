import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createProviderCommandRunner,
  type CommandResult
} from "../../electron/services/providers/providerCommandRunner";

const FIXTURE_READINESS_TIMEOUT_MS = 5_000;

export class ProviderCommandFixture {
  readonly tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-command-"));
  private readonly pids = new Set<number>();

  createRunner(extraEnvironment: NodeJS.ProcessEnv = {}, forceKillDelayMs?: number) {
    return createProviderCommandRunner({
      environment: {
        PATH: `${this.tempDir}${path.delimiter}${process.env.PATH ?? ""}`,
        HOME: this.tempDir,
        ...extraEnvironment
      },
      forceKillDelayMs
    });
  }

  commandInput(overrides: Partial<{
    stdin: string;
    timeoutMs: number;
    signal: AbortSignal;
  }> = {}) {
    return {
      command: "codex" as const,
      args: ["login", "status"],
      cwd: this.tempDir,
      timeoutMs: 5_000,
      ...overrides
    };
  }

  writeFixture(source: string, command = "codex"): void {
    const fixturePath = path.join(this.tempDir, command);
    fs.writeFileSync(fixturePath, `#!/usr/bin/env node\n${source}\n`, { mode: 0o755 });
  }

  writeSigtermIgnoringFixture(): { pidPath: string; sigtermPath: string } {
    const pidPath = path.join(this.tempDir, "ignoring-child.pid");
    const sigtermPath = path.join(this.tempDir, "sigterm-observed");
    this.writeFixture(`
      const fs = require("node:fs");
      process.on("SIGTERM", () => fs.writeFileSync(${JSON.stringify(sigtermPath)}, "ignored"));
      fs.writeFileSync(${JSON.stringify(pidPath)}, String(process.pid));
      setInterval(() => undefined, 1_000);
    `);
    return { pidPath, sigtermPath };
  }

  trackPid(pid: number): void {
    this.pids.add(pid);
  }

  async waitForFile(filePath: string): Promise<string> {
    await this.waitFor(() => fs.existsSync(filePath), `fixture file ${filePath}`);
    return fs.readFileSync(filePath, "utf8");
  }

  async waitFor(check: () => boolean, description: string): Promise<void> {
    const deadline = Date.now() + FIXTURE_READINESS_TIMEOUT_MS;
    while (!check()) {
      if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${description}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  isProcessAlive(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
      throw error;
    }
  }

  async cleanupProcessFromFile(pidPath: string, knownPid: number | null): Promise<void> {
    const pid = knownPid ?? readPid(pidPath);
    if (pid !== null) await this.cleanupProcess(pid);
  }

  async cleanup(): Promise<void> {
    for (const pid of [...this.pids]) await this.cleanupProcess(pid);
    fs.rmSync(this.tempDir, { recursive: true, force: true });
  }

  private async cleanupProcess(pid: number): Promise<void> {
    if (this.isProcessAlive(pid)) {
      process.kill(pid, "SIGKILL");
      await this.waitFor(() => !this.isProcessAlive(pid), "fixture cleanup");
    }
    this.pids.delete(pid);
  }
}

export function observeOperation(operation: Promise<CommandResult>) {
  return operation.then(
    (value) => ({ status: "fulfilled" as const, value }),
    (reason: unknown) => ({ status: "rejected" as const, reason })
  );
}

export function claudeAnalysisArgs(): string[] {
  return [
    "-p", "--output-format", "json", "--permission-mode", "plan", "--max-turns", "1",
    "--setting-sources", "", "--strict-mcp-config", "--mcp-config",
    JSON.stringify({ mcpServers: {} }), "--tools", "", "--no-session-persistence"
  ];
}

export function withoutOption(args: readonly string[], option: string, hasValue = false): string[] {
  const index = args.indexOf(option);
  return args.filter((_arg, candidateIndex) =>
    candidateIndex !== index && (!hasValue || candidateIndex !== index + 1)
  );
}

export function replaceOptionValue(args: readonly string[], option: string, value: string): string[] {
  const index = args.indexOf(option);
  return args.map((arg, candidateIndex) => candidateIndex === index + 1 ? value : arg);
}

function readPid(pidPath: string): number | null {
  if (!fs.existsSync(pidPath)) return null;
  const pid = Number(fs.readFileSync(pidPath, "utf8"));
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}
