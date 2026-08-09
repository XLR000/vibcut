import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  runProviderCommand,
  type ProviderCommandRunner
} from "../providers/providerCommandRunner";
import {
  assertAgentNotAborted,
  assertProviderType,
  buildModelAnalysisPrompt,
  parseAndMergeModelResponse
} from "./providerAdapterSupport";
import type { AgentProviderAdapter, AgentProviderInput } from "./providerAdapterContract";

const ANALYSIS_TIMEOUT_MS = 60_000;

export class ClaudeCodeProviderAdapter implements AgentProviderAdapter {
  readonly providerType = "ClaudeCode" as const;
  private readonly runCommand: ProviderCommandRunner;
  private readonly createTemporaryDirectory: () => Promise<string>;

  constructor(options: {
    runCommand?: ProviderCommandRunner;
    createTemporaryDirectory?: () => Promise<string>;
  } = {}) {
    this.runCommand = options.runCommand ?? runProviderCommand;
    this.createTemporaryDirectory = options.createTemporaryDirectory ?? (() =>
      fs.mkdtemp(path.join(os.tmpdir(), "vibcut-claude-agent-")));
  }

  async analyze(input: AgentProviderInput) {
    assertAgentNotAborted(input.signal);
    assertProviderType(input.provider, this.providerType);
    const prompt = buildModelAnalysisPrompt(input);
    const cwd = await this.createTemporaryDirectory();

    let stdout: string;
    try {
      const result = await this.runCommand({
        command: "claude",
        args: [
          "-p",
          "--output-format",
          "json",
          "--permission-mode",
          "plan",
          "--max-turns",
          "1",
          "--setting-sources",
          "",
          "--strict-mcp-config",
          "--mcp-config",
          '{"mcpServers":{}}',
          "--tools",
          "",
          "--no-session-persistence"
        ],
        cwd,
        stdin: prompt,
        timeoutMs: ANALYSIS_TIMEOUT_MS,
        signal: input.signal
      });
      stdout = result.stdout;
    } catch {
      assertAgentNotAborted(input.signal);
      throw new Error("Claude Code Agent 分析失败");
    } finally {
      await fs.rm(cwd, { recursive: true, force: true });
    }

    assertAgentNotAborted(input.signal);
    return parseAndMergeModelResponse(extractClaudeResult(stdout), input);
  }
}

function extractClaudeResult(stdout: string): string {
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (isRecord(parsed) && typeof parsed.result === "string" && parsed.result.trim()) {
      return parsed.result;
    }
  } catch {
    // CLI output is external and must not be included in the stable error.
  }
  throw new Error("模型未返回有效剪辑建议");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
