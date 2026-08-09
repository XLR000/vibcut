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
