import { create } from "zustand";
import type {
  AgentRunSummary,
  AgentStateSnapshot,
  ClipSuggestionSummary,
  SuggestionAction,
  SuggestionStatus
} from "../../shared/agent/types";

interface AgentState {
  projectId: string | null;
  mediaAssetId: string | null;
  run: AgentRunSummary | null;
  suggestions: ClipSuggestionSummary[];
  status: "idle" | "loading" | "ready" | "running" | "error";
  errorMessage: string | null;
  clear: () => void;
  load: (projectId: string, mediaAssetId: string) => Promise<void>;
  start: (projectId: string, mediaAssetId: string, instruction: string) => Promise<void>;
  cancel: (runId: string) => Promise<void>;
  updateSuggestion: (input: {
    projectId: string;
    suggestionId: string;
    action?: SuggestionAction;
    selected?: boolean;
    status?: SuggestionStatus;
  }) => Promise<void>;
  deleteSuggestion: (projectId: string, suggestionId: string) => Promise<void>;
  acceptLowRisk: (projectId: string, mediaAssetId: string) => Promise<void>;
}

let requestId = 0;

export const useAgentStore = create<AgentState>((set, get) => ({
  projectId: null,
  mediaAssetId: null,
  run: null,
  suggestions: [],
  status: "idle",
  errorMessage: null,

  clear() {
    requestId += 1;
    set({
      projectId: null,
      mediaAssetId: null,
      run: null,
      suggestions: [],
      status: "idle",
      errorMessage: null
    });
  },

  async load(projectId, mediaAssetId) {
    const api = window.vibcut?.agent;
    if (!api) {
      set({ status: "error", errorMessage: "Agent 服务未连接" });
      return;
    }
    const currentRequest = ++requestId;
    set({ projectId, mediaAssetId, status: "loading", errorMessage: null });
    try {
      const snapshot = await api.getState({ projectId, mediaAssetId });
      if (currentRequest !== requestId) return;
      applySnapshot(set, get, snapshot);
    } catch (error) {
      if (currentRequest !== requestId) return;
      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async start(projectId, mediaAssetId, instruction) {
    const api = window.vibcut?.agent;
    if (!api) {
      set({ status: "error", errorMessage: "Agent 服务未连接" });
      return;
    }
    const currentRequest = ++requestId;
    set({ projectId, mediaAssetId, status: "running", errorMessage: null });
    try {
      const snapshot = await api.start({ projectId, mediaAssetId, instruction });
      if (
        currentRequest !== requestId ||
        get().projectId !== projectId ||
        get().mediaAssetId !== mediaAssetId
      ) return;
      applySnapshot(set, get, snapshot);
    } catch (error) {
      if (
        currentRequest !== requestId ||
        get().projectId !== projectId ||
        get().mediaAssetId !== mediaAssetId
      ) return;
      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async cancel(runId) {
    const api = window.vibcut?.agent;
    if (!api) return;
    try {
      const snapshot = await api.cancel(runId);
      if (
        get().projectId === snapshot.projectId &&
        get().mediaAssetId === snapshot.mediaAssetId
      ) {
        applySnapshot(set, get, snapshot);
      }
    } catch (error) {
      if (get().run?.id !== runId) return;
      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async updateSuggestion(input) {
    const api = window.vibcut?.agent;
    if (!api) return;
    try {
      const updated = await api.updateSuggestion(input);
      if (get().projectId !== input.projectId) return;
      set((state) => ({
        suggestions: state.suggestions.map((item) => item.id === updated.id ? updated : item),
        errorMessage: null
      }));
    } catch (error) {
      if (get().projectId !== input.projectId) return;
      set({ errorMessage: getErrorMessage(error) });
    }
  },

  async deleteSuggestion(projectId, suggestionId) {
    const api = window.vibcut?.agent;
    if (!api) return;
    try {
      await api.deleteSuggestion({ projectId, suggestionId });
      if (get().projectId !== projectId) return;
      set((state) => ({
        suggestions: state.suggestions.filter((item) => item.id !== suggestionId),
        errorMessage: null
      }));
    } catch (error) {
      if (get().projectId !== projectId) return;
      set({ errorMessage: getErrorMessage(error) });
    }
  },

  async acceptLowRisk(projectId, mediaAssetId) {
    const api = window.vibcut?.agent;
    if (!api) return;
    try {
      const suggestions = await api.acceptLowRisk({ projectId, mediaAssetId });
      if (get().projectId !== projectId || get().mediaAssetId !== mediaAssetId) return;
      set({ suggestions, errorMessage: null });
    } catch (error) {
      if (get().projectId !== projectId || get().mediaAssetId !== mediaAssetId) return;
      set({ errorMessage: getErrorMessage(error) });
    }
  }
}));

export function subscribeToAgentState(): () => void {
  return window.vibcut?.agent?.onUpdated((snapshot) => {
    const state = useAgentStore.getState();
    if (
      state.projectId === snapshot.projectId &&
      state.mediaAssetId === snapshot.mediaAssetId
    ) {
      applySnapshot(useAgentStore.setState, useAgentStore.getState, snapshot);
    }
  }) ?? (() => undefined);
}

function applySnapshot(
  set: (partial: Partial<AgentState>) => void,
  get: () => AgentState,
  snapshot: AgentStateSnapshot
): void {
  if (!shouldApplySnapshot(get().run, snapshot.run)) return;
  set({
    projectId: snapshot.projectId,
    mediaAssetId: snapshot.mediaAssetId,
    run: snapshot.run,
    suggestions: snapshot.suggestions,
    status: snapshot.run?.status === "running" || snapshot.run?.status === "queued"
      ? "running"
      : snapshot.run?.status === "failed"
        ? "error"
        : "ready",
    errorMessage: snapshot.run?.errorMessage ?? null
  });
}

function shouldApplySnapshot(
  current: AgentRunSummary | null,
  incoming: AgentRunSummary | null
): boolean {
  if (!current || !incoming || current.id !== incoming.id) return true;
  if (current.updatedAt > incoming.updatedAt) return false;
  if (current.updatedAt < incoming.updatedAt) return true;
  return statusRank(incoming.status) >= statusRank(current.status);
}

function statusRank(status: AgentRunSummary["status"]): number {
  if (status === "queued") return 0;
  if (status === "running") return 1;
  return 2;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Agent 操作失败";
}
