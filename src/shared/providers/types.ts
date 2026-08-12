export type ProviderType = "Codex" | "ClaudeCode" | "ThirdPartyAPI";
export type ProviderPreset = "codex-cli" | "claude-code-cli" | "qwen-bailian" | "custom-responses";
export type ProviderAuthStatus = "not_configured" | "connecting" | "connected" | "error" | "unavailable";
export type ProviderTypePreset =
  | { providerType: "Codex"; preset: "codex-cli" }
  | { providerType: "ClaudeCode"; preset: "claude-code-cli" }
  | { providerType: "ThirdPartyAPI"; preset: "qwen-bailian" | "custom-responses" };

type ProviderPresetFor<T extends ProviderType> = Extract<
  ProviderTypePreset,
  { providerType: T }
>["preset"];

export const DEFAULT_PROVIDER_PRESET: Record<ProviderType, ProviderPreset> = {
  Codex: "codex-cli",
  ClaudeCode: "claude-code-cli",
  ThirdPartyAPI: "custom-responses"
};

export const PROVIDER_PRESETS_BY_TYPE = {
  Codex: ["codex-cli"],
  ClaudeCode: ["claude-code-cli"],
  ThirdPartyAPI: ["qwen-bailian", "custom-responses"]
} as const satisfies Record<ProviderType, readonly ProviderPreset[]>;

export function isProviderPresetForType<T extends ProviderType>(
  providerType: T,
  preset: ProviderPreset
): preset is ProviderPresetFor<T> {
  return (PROVIDER_PRESETS_BY_TYPE[providerType] as readonly ProviderPreset[]).includes(preset);
}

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

interface ProviderConfigInputBase {
  modelId?: string;
  reasoningLevel?: "low" | "medium" | "high";
}

export type ConfigureProviderInput =
  | (ProviderConfigInputBase & { providerType: "Codex"; preset?: "codex-cli" })
  | (ProviderConfigInputBase & { providerType: "ClaudeCode"; preset?: "claude-code-cli" })
  | (ProviderConfigInputBase & {
    providerType: "ThirdPartyAPI";
    preset?: "qwen-bailian" | "custom-responses";
    endpoint?: string;
    apiKey?: string;
  });
