export type ProviderType = "Codex" | "ClaudeCode" | "ThirdPartyAPI";
export type ProviderPreset = "codex-cli" | "claude-code-cli" | "qwen-bailian" | "custom-responses";
export type ProviderAuthStatus = "not_configured" | "connecting" | "connected" | "error" | "unavailable";

export interface ProviderConfigSummary {
  id: string;
  providerType: ProviderType;
  displayName: string;
  authStatus: ProviderAuthStatus;
  modelId: string | null;
  reasoningLevel: string | null;
  preset: ProviderPreset;
  baseUrl: string | null;
  lastError: string | null;
  credentialConfigured: boolean;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SaveProviderConfigInput {
  providerType: ProviderType;
  preset?: ProviderPreset;
  modelId?: string;
  reasoningLevel?: string;
}
