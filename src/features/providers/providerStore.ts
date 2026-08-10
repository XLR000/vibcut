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

const PROVIDER_ERROR_MESSAGES = {
  load: "Provider 列表加载失败，请重试",
  refresh: "Provider 状态检测失败，请重试",
  configure: "Provider 配置失败，请检查设置后重试",
  test: "Provider 连接测试失败，请重试",
  clear: "凭证清除失败，请重试"
} as const;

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
    } catch {
      setProviderError(set, PROVIDER_ERROR_MESSAGES.load);
    }
  },

  async refreshProviders() {
    const api = window.vibcut?.providers;
    if (!api) return setProviderError(set, "Provider 服务未连接");
    set({ status: "refreshing", activeProviderId: null, errorMessage: null });
    try {
      set({ providers: await api.refreshStatuses(), status: "ready" });
    } catch {
      setProviderError(set, PROVIDER_ERROR_MESSAGES.refresh);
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
      } catch {
        setProviderError(set, PROVIDER_ERROR_MESSAGES.configure);
      }
      return result;
    } catch {
      setProviderError(set, PROVIDER_ERROR_MESSAGES.configure);
      return null;
    }
  },

  async testProvider(providerId) {
    return runProviderMutation(
      set,
      "testing",
      providerId,
      PROVIDER_ERROR_MESSAGES.test,
      async () => {
        const api = requireProviderApi();
        const result = await api.testConnection(providerId);
        return { result, providers: await api.list() };
      }
    );
  },

  async clearCredential(providerId) {
    return runProviderMutation(
      set,
      "clearing",
      providerId,
      PROVIDER_ERROR_MESSAGES.clear,
      async () => {
        const api = requireProviderApi();
        const result = await api.clearCredential(providerId);
        return { result, providers: await api.list() };
      }
    );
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
  errorMessage: string,
  operation: () => Promise<{ result: ProviderConfigSummary; providers: ProviderConfigSummary[] }>
): Promise<ProviderConfigSummary | null> {
  try {
    requireProviderApi();
    set({ status, activeProviderId, errorMessage: null });
    const { result, providers } = await operation();
    set({ providers, status: "ready", activeProviderId: null });
    return result;
  } catch {
    setProviderError(set, errorMessage);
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
