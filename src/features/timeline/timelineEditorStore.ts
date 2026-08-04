import { create } from "zustand";
import type { TimelineSummary } from "../../shared/timeline/types";

type EditorStatus = "idle" | "loading" | "applying" | "saving" | "ready" | "error";

interface TimelineEditorState {
  projectId: string | null;
  mediaAssetId: string | null;
  timeline: TimelineSummary | null;
  selectedClipId: string | null;
  snappingEnabled: boolean;
  status: EditorStatus;
  errorMessage: string | null;
  scopeMessage: string | null;
  clear: () => void;
  load: (projectId: string, mediaAssetId: string) => Promise<void>;
  apply: (projectId: string, mediaAssetId: string, suggestionIds: string[]) => Promise<boolean>;
  cancelApply: () => Promise<void>;
  adjustBoundary: (clipId: string, edge: "start" | "end", deltaMs: number) => Promise<void>;
  deleteClip: (clipId: string) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  selectClip: (clipId: string | null) => void;
  toggleSnapping: () => void;
  showScopeMessage: () => void;
}

let requestId = 0;

export const useTimelineEditorStore = create<TimelineEditorState>((set, get) => ({
  projectId: null,
  mediaAssetId: null,
  timeline: null,
  selectedClipId: null,
  snappingEnabled: true,
  status: "idle",
  errorMessage: null,
  scopeMessage: null,

  clear() {
    requestId += 1;
    set({
      projectId: null,
      mediaAssetId: null,
      timeline: null,
      selectedClipId: null,
      status: "idle",
      errorMessage: null,
      scopeMessage: null
    });
  },

  async load(projectId, mediaAssetId) {
    const api = window.vibcut?.timeline;
    if (!api) return set({ status: "error", errorMessage: "时间线服务未连接" });
    const currentRequest = ++requestId;
    set({ projectId, mediaAssetId, timeline: null, selectedClipId: null, status: "loading", errorMessage: null });
    try {
      const timeline = await api.getState({ projectId, mediaAssetId });
      if (currentRequest !== requestId) return;
      set({ timeline, status: "ready", errorMessage: null });
    } catch (error) {
      if (currentRequest === requestId) set({ status: "error", errorMessage: message(error) });
    }
  },

  async apply(projectId, mediaAssetId, suggestionIds) {
    if (get().status === "saving" || get().status === "applying") return false;
    const api = window.vibcut?.timeline;
    if (!api) {
      set({ status: "error", errorMessage: "时间线服务未连接" });
      return false;
    }
    const currentRequest = ++requestId;
    set({ projectId, mediaAssetId, status: "applying", errorMessage: null });
    try {
      const timeline = await api.apply({
        projectId,
        mediaAssetId,
        selectedSuggestionIds: suggestionIds
      });
      if (currentRequest !== requestId) return false;
      set({ timeline, selectedClipId: timeline.clips[0]?.id ?? null, status: "ready" });
      return true;
    } catch (error) {
      if (currentRequest !== requestId) return false;
      const errorMessage = message(error);
      set({
        status: errorMessage.includes("已取消") ? "ready" : "error",
        errorMessage: errorMessage.includes("已取消") ? null : errorMessage
      });
      return false;
    }
  },

  async cancelApply() {
    const { projectId, mediaAssetId } = get();
    if (!projectId || !mediaAssetId) return;
    try {
      await window.vibcut?.timeline?.cancelApply({ projectId, mediaAssetId });
    } catch (error) {
      set({ status: "error", errorMessage: message(error) });
    }
  },

  async adjustBoundary(clipId, edge, deltaMs) {
    const context = ownedContext(get());
    if (!context) return;
    await mutate(set, get, () => window.vibcut!.timeline!.adjustBoundary({
      ...context,
      clipId,
      edge,
      deltaMs
    }));
  },

  async deleteClip(clipId) {
    const context = ownedContext(get());
    if (!context) return;
    await mutate(set, get, () => window.vibcut!.timeline!.deleteClip({ ...context, clipId }));
  },

  async undo() {
    const context = ownedContext(get());
    if (!context) return;
    await mutate(set, get, () => window.vibcut!.timeline!.undo(context));
  },

  async redo() {
    const context = ownedContext(get());
    if (!context) return;
    await mutate(set, get, () => window.vibcut!.timeline!.redo(context));
  },

  selectClip(selectedClipId) {
    set({ selectedClipId });
  },
  toggleSnapping() {
    set((state) => ({ snappingEnabled: !state.snappingEnabled }));
  },
  showScopeMessage() {
    set({ scopeMessage: "自由多轨、转场、叠加和关键帧不在 v1 范围" });
  }
}));

function ownedContext(state: TimelineEditorState) {
  return state.projectId && state.timeline
    ? { projectId: state.projectId, timelineId: state.timeline.id }
    : null;
}

async function mutate(
  set: (
    partial: Partial<TimelineEditorState> |
      ((state: TimelineEditorState) => Partial<TimelineEditorState>)
  ) => void,
  get: () => TimelineEditorState,
  action: () => Promise<TimelineSummary>
): Promise<void> {
  const projectId = get().projectId;
  const timelineId = get().timeline?.id;
  if (!projectId || !timelineId || get().status === "saving" || get().status === "applying") return;
  set({ status: "saving", errorMessage: null });
  try {
    const timeline = await action();
    if (get().projectId !== projectId || get().timeline?.id !== timelineId) return;
    set((state) => ({
      timeline,
      selectedClipId: timeline.clips.some((clip) => clip.id === state.selectedClipId)
        ? state.selectedClipId
        : timeline.clips[0]?.id ?? null,
      status: "ready"
    }));
  } catch (error) {
    if (get().projectId === projectId && get().timeline?.id === timelineId) {
      set({ status: "error", errorMessage: message(error) });
    }
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "时间线操作失败";
}
