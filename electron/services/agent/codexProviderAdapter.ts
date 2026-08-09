import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  runProviderCommand,
  type ProviderCommandRunner
} from "../providers/providerCommandRunner";
import {
  MODEL_DETECTION_SCHEMA,
  assertAgentNotAborted,
  assertProviderType,
  buildModelAnalysisPrompt,
  parseAndMergeModelResponse
} from "./providerAdapterSupport";
import type { AgentProviderAdapter, AgentProviderInput } from "./providerAdapterContract";

const ANALYSIS_TIMEOUT_MS = 60_000;
const OUTPUT_SCHEMA_FILE = "model-detections.schema.json";

export class CodexProviderAdapter implements AgentProviderAdapter {
  readonly providerType = "Codex" as const;
  private readonly runCommand: ProviderCommandRunner;
  private readonly createTemporaryDirectory: () => Promise<string>;
  private readonly writeSchemaFile: (filePath: string, contents: string) => Promise<void>;

  constructor(options: {
    runCommand?: ProviderCommandRunner;
    createTemporaryDirectory?: () => Promise<string>;
    writeSchemaFile?: (filePath: string, contents: string) => Promise<void>;
  } = {}) {
    this.runCommand = options.runCommand ?? runProviderCommand;
    this.createTemporaryDirectory = options.createTemporaryDirectory ?? (() =>
      fs.mkdtemp(path.join(os.tmpdir(), "vibcut-codex-agent-")));
    this.writeSchemaFile = options.writeSchemaFile ?? ((filePath, contents) =>
      fs.writeFile(filePath, contents, {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600
      }));
  }

  async analyze(input: AgentProviderInput) {
    assertAgentNotAborted(input.signal);
    assertProviderType(input.provider, this.providerType);
    const prompt = buildModelAnalysisPrompt(input);
    const cwd = await this.createTemporaryDirectory();
    let stdout: string;
    try {
      try {
        const schemaPath = path.join(cwd, OUTPUT_SCHEMA_FILE);
        await this.writeSchemaFile(schemaPath, JSON.stringify(MODEL_DETECTION_SCHEMA));
        const result = await this.runCommand({
          command: "codex",
          args: [
            "exec",
            "--ephemeral",
            "--sandbox",
            "read-only",
            "--ignore-rules",
            "--skip-git-repo-check",
            "--output-schema",
            schemaPath,
            "-"
          ],
          cwd,
          stdin: prompt,
          timeoutMs: ANALYSIS_TIMEOUT_MS,
          signal: input.signal
        });
        stdout = result.stdout;
      } catch {
        assertAgentNotAborted(input.signal);
        throw new Error("Codex Agent 分析失败");
      }
    } finally {
      await fs.rm(cwd, { recursive: true, force: true });
    }

    assertAgentNotAborted(input.signal);
    return parseAndMergeModelResponse(stdout, input);
  }
}
