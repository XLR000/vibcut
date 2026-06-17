export type ProviderType = "Codex" | "ClaudeCode" | "ThirdPartyAPI";
export type ProviderAuthStatus = "not_configured" | "connecting" | "connected" | "error";

export interface ProviderConfigSummary {
  id: string;
  providerType: ProviderType;
  displayName: string;
  authStatus: ProviderAuthStatus;
  modelId: string | null;
  reasoningLevel: string | null;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SaveProviderConfigInput {
  providerType: ProviderType;
  modelId?: string;
  reasoningLevel?: string;
}
