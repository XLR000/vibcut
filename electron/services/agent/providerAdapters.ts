import type { ProviderType } from "../../../src/shared/providers/types";
import type { ProviderCommandRunner } from "../providers/providerCommandRunner";
import type { ResponsesClient } from "../providers/responsesClient";
import { ClaudeCodeProviderAdapter } from "./claudeCodeProviderAdapter";
import { CodexProviderAdapter } from "./codexProviderAdapter";
import type { AgentProviderAdapter } from "./providerAdapterContract";
import {
  ResponsesProviderAdapter,
  type ProviderCredentialResolver
} from "./responsesProviderAdapter";

export type { AgentProviderAdapter, AgentProviderInput } from "./providerAdapterContract";

export interface CreateProviderAdaptersOptions {
  resolveCredential: ProviderCredentialResolver;
  commandRunner?: ProviderCommandRunner;
  responsesClient?: Pick<ResponsesClient, "create">;
  createTemporaryDirectory?: () => Promise<string>;
}

export function createProviderAdapters(
  options: CreateProviderAdaptersOptions
): AgentProviderAdapter[] {
  const cliOptions = {
    runCommand: options.commandRunner,
    createTemporaryDirectory: options.createTemporaryDirectory
  };
  return [
    new CodexProviderAdapter(cliOptions),
    new ClaudeCodeProviderAdapter(cliOptions),
    new ResponsesProviderAdapter({
      responsesClient: options.responsesClient,
      resolveCredential: options.resolveCredential
    })
  ];
}

export function createPlaceholderProviderAdapters(): AgentProviderAdapter[] {
  return (["Codex", "ClaudeCode", "ThirdPartyAPI"] as const).map((providerType) => ({
    providerType,
    async analyze() {
      throw new Error(`${providerLabel(providerType)} Agent 尚未连接，请检查配置后重试`);
    }
  }));
}

function providerLabel(providerType: ProviderType): string {
  if (providerType === "ClaudeCode") return "Claude Code";
  if (providerType === "ThirdPartyAPI") return "第三方 API";
  return "Codex";
}
