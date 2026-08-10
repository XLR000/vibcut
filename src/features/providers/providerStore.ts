import { create } from "zustand";
import type {
  ConfigureProviderInput,
  ProviderConfigSummary,
  ProviderPreset,
  ProviderType
} from "../../shared/providers/types";

type ProviderStatus = "idle" | "loading" | "saving" | "testing" | "clearing" | "refreshing" | "ready" | "error";

interface ProviderState {
  providers: ProviderConfigSummary[];
  status: ProviderStatus;
  activeProviderId: string | null;
  errorMessage: string | null;
  loadProviders: () => Promise<void>;
  refreshProviders: () => Promise<void>;
  configureProvider: (input: ConfigureProviderInput) => Promise<ProviderConfigSummary | null>;
  testProvider: (providerId: string) => Promise<ProviderConfigSummary | null>;
  clearCredential: (providerId: string) => Promise<ProviderConfigSummary | null>;
}

export const useProviderStore = create<ProviderState>((set, get) => ({
  providers: [],
  status: "idle",
  activeProviderId: null,
  errorMessage: null,

  async loadProviders() {
    const api = window.vibcut?.providers;
    if (!api) return setProviderError(set, "Provider 服务未连接");
    set({ status: "loading", activeProviderId: null, errorMessage: null });
    try {
      set({ providers: await api.list(), status: "ready" });
    } catch (error) {
      setProviderError(set, getErrorMessage(error));
    }
  },

  async refreshProviders() {
    const api = window.vibcut?.providers;
    if (!api) return setProviderError(set, "Provider 服务未连接");
    set({ status: "refreshing", activeProviderId: null, errorMessage: null });
    try {
      set({ providers: await api.refreshStatuses(), status: "ready" });
    } catch (error) {
      setProviderError(set, getErrorMessage(error));
    }
  },

  async configureProvider(input) {
    try {
      const api = requireProviderApi();
      set({ status: "saving", activeProviderId: input.providerType, errorMessage: null });
      const result = await api.configure(input);
      set({
        providers: mergeProviderResult(get().providers, result),
        status: "ready",
        activeProviderId: null
      });
      try {
        set({ providers: await api.list() });
      } catch (error) {
        setProviderError(set, getErrorMessage(error));
      }
      return result;
    } catch (error) {
      setProviderError(set, getErrorMessage(error));
      return null;
    }
  },

  async testProvider(providerId) {
    return runProviderMutation(set, "testing", providerId, async () => {
      const api = requireProviderApi();
      const result = await api.testConnection(providerId);
      return { result, providers: await api.list() };
    });
  },

  async clearCredential(providerId) {
    return runProviderMutation(set, "clearing", providerId, async () => {
      const api = requireProviderApi();
      const result = await api.clearCredential(providerId);
      return { result, providers: await api.list() };
    });
  }
}));

export function getProviderLabel(providerType: ProviderType, preset?: ProviderPreset): string {
  if (preset === "qwen-bailian") return "通义千问";
  if (preset === "custom-responses") return "自定义 Responses";
  if (providerType === "ClaudeCode") return "Claude Code";
  if (providerType === "ThirdPartyAPI") return "第三方 API";
  return "Codex";
}

export function getProviderStatusText(status: ProviderConfigSummary["authStatus"]): string {
  if (status === "connecting") return "连接中";
  if (status === "connected") return "已连接";
  if (status === "error") return "错误";
  if (status === "unavailable") return "不可用";
  return "未配置";
}

async function runProviderMutation(
  set: (partial: Partial<ProviderState>) => void,
  status: Extract<ProviderStatus, "saving" | "testing" | "clearing">,
  activeProviderId: string,
  operation: () => Promise<{ result: ProviderConfigSummary; providers: ProviderConfigSummary[] }>
): Promise<ProviderConfigSummary | null> {
  try {
    requireProviderApi();
    set({ status, activeProviderId, errorMessage: null });
    const { result, providers } = await operation();
    set({ providers, status: "ready", activeProviderId: null });
    return result;
  } catch (error) {
    setProviderError(set, getErrorMessage(error));
    return null;
  }
}

function requireProviderApi() {
  const api = window.vibcut?.providers;
  if (!api) throw new Error("Provider 服务未连接");
  return api;
}

function mergeProviderResult(
  providers: ProviderConfigSummary[],
  result: ProviderConfigSummary
): ProviderConfigSummary[] {
  const remaining = providers
    .filter((provider) => provider.id !== result.id && provider.preset !== result.preset)
    .map((provider) => result.isDefault ? { ...provider, isDefault: false } : provider);
  return [result, ...remaining];
}

function setProviderError(set: (partial: Partial<ProviderState>) => void, errorMessage: string) {
  set({ status: "error", activeProviderId: null, errorMessage });
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Provider 操作失败";
}
