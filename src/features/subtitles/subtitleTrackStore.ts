import { create } from "zustand";
import type {
  SubtitleTrackSummary,
  UpdateSubtitleCueInput,
  UpdateSubtitleTrackInput
} from "../../shared/subtitles/types";

interface SubtitleTrackState {
  track: SubtitleTrackSummary | null;
  projectId: string | null;
  mediaAssetId: string | null;
  status: "idle" | "loading" | "saving" | "ready" | "error";
  errorMessage: string | null;
  clear: () => void;
  load: (projectId: string, mediaAssetId: string) => Promise<void>;
  updateTrack: (changes: Pick<UpdateSubtitleTrackInput, "enabled" | "style">) => Promise<boolean>;
  updateCue: (changes: Omit<UpdateSubtitleCueInput, "projectId">) => Promise<boolean>;
}

let requestId = 0;

export const useSubtitleTrackStore = create<SubtitleTrackState>((set, get) => ({
  track: null,
  projectId: null,
  mediaAssetId: null,
  status: "idle",
  errorMessage: null,
  clear() {
    requestId += 1;
    set({
      track: null,
      projectId: null,
      mediaAssetId: null,
      status: "idle",
      errorMessage: null
    });
  },
  async load(projectId, mediaAssetId) {
    const api = window.vibcut?.subtitleTracks;
    const currentRequest = ++requestId;
    set({ projectId, mediaAssetId, status: "loading", errorMessage: null });
    if (!api) return set({ track: null, status: "error", errorMessage: "字幕轨服务未连接" });
    try {
      const track = await api.getState({ projectId, mediaAssetId });
      if (currentRequest === requestId) set({ track, status: "ready", errorMessage: null });
    } catch (error) {
      if (currentRequest === requestId) set({ status: "error", errorMessage: message(error) });
    }
  },
  async updateTrack(changes) {
    const { projectId, mediaAssetId } = get();
    const api = window.vibcut?.subtitleTracks;
    if (!projectId || !mediaAssetId || !api) return false;
    const currentRequest = ++requestId;
    set({ status: "saving", errorMessage: null });
    try {
      const track = await api.updateTrack({ projectId, mediaAssetId, ...changes });
      if (currentRequest === requestId) set({ track, status: "ready", errorMessage: null });
      return currentRequest === requestId;
    } catch (error) {
      if (currentRequest === requestId) set({ status: "error", errorMessage: message(error) });
      return false;
    }
  },
  async updateCue(changes) {
    const { projectId } = get();
    const api = window.vibcut?.subtitleTracks;
    if (!projectId || !api) return false;
    const currentRequest = ++requestId;
    set({ status: "saving", errorMessage: null });
    try {
      const track = await api.updateCue({ projectId, ...changes });
      if (currentRequest === requestId) set({ track, status: "ready", errorMessage: null });
      return currentRequest === requestId;
    } catch (error) {
      if (currentRequest === requestId) set({ status: "error", errorMessage: message(error) });
      return false;
    }
  }
}));

function message(error: unknown): string {
  return error instanceof Error ? error.message : "字幕轨操作失败";
}
