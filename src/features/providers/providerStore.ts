import { create } from "zustand";
import type {
  ProviderConfigSummary,
  ProviderType,
  SaveProviderConfigInput
} from "../../shared/providers/types";

interface ProviderState {
  providers: ProviderConfigSummary[];
  status: "idle" | "loading" | "ready" | "error";
  pendingProviderType: ProviderType | null;
  errorMessage: string | null;
  loadProviders: () => Promise<void>;
  saveDefaultProvider: (input: SaveProviderConfigInput) => Promise<void>;
}

export const useProviderStore = create<ProviderState>((set) => ({
  providers: [],
  status: "idle",
  pendingProviderType: null,
  errorMessage: null,

  async loadProviders() {
    const api = window.vibcut?.providers;
    if (!api) {
      set({ status: "error", errorMessage: "Provider 服务未连接" });
      return;
    }

    set({ status: "loading", pendingProviderType: null, errorMessage: null });
    try {
      const providers = await api.list();
      set({ providers, status: "ready", pendingProviderType: null });
    } catch (error) {
      set({ status: "error", pendingProviderType: null, errorMessage: getErrorMessage(error) });
    }
  },

  async saveDefaultProvider(input: SaveProviderConfigInput) {
    const api = window.vibcut?.providers;
    if (!api) {
      set({ status: "error", errorMessage: "Provider 服务未连接" });
      return;
    }

    set({ status: "loading", pendingProviderType: input.providerType, errorMessage: null });
    try {
      await api.saveDefault(input);
      const providers = await api.list();
      set({ providers, status: "ready", pendingProviderType: null });
    } catch (error) {
      set({ status: "error", pendingProviderType: input.providerType, errorMessage: getErrorMessage(error) });
    }
  }
}));

export function getProviderLabel(providerType: ProviderType): string {
  if (providerType === "ClaudeCode") {
    return "Claude Code";
  }

  if (providerType === "ThirdPartyAPI") {
    return "第三方 API";
  }

  return "Codex";
}

export function getProviderStatusText(status: ProviderConfigSummary["authStatus"]): string {
  if (status === "connecting") {
    return "连接中";
  }

  if (status === "connected") {
    return "已连接";
  }

  if (status === "error") {
    return "错误";
  }

  return "未配置";
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Provider 操作失败";
}
