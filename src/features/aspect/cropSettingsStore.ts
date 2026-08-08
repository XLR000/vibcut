import { create } from "zustand";
import type {
  CropSettingsSummary,
  UpdateCropSettingsInput
} from "../../shared/aspect/types";

type CropChanges = Omit<UpdateCropSettingsInput, "projectId" | "mediaAssetId">;

interface CropSettingsState {
  settings: CropSettingsSummary | null;
  projectId: string | null;
  mediaAssetId: string | null;
  status: "idle" | "loading" | "saving" | "ready" | "error";
  errorMessage: string | null;
  clear: () => void;
  load: (projectId: string, mediaAssetId: string) => Promise<void>;
  update: (changes: CropChanges) => Promise<boolean>;
}

let requestId = 0;

export const useCropSettingsStore = create<CropSettingsState>((set, get) => ({
  settings: null,
  projectId: null,
  mediaAssetId: null,
  status: "idle",
  errorMessage: null,
  clear() {
    requestId += 1;
    set({ settings: null, projectId: null, mediaAssetId: null, status: "idle", errorMessage: null });
  },
  async load(projectId, mediaAssetId) {
    const api = window.vibcut?.cropSettings;
    const currentRequest = ++requestId;
    set({ projectId, mediaAssetId, status: "loading", errorMessage: null });
    if (!api) return set({ settings: null, status: "error", errorMessage: "画面设置服务未连接" });
    try {
      const settings = await api.getState({ projectId, mediaAssetId });
      if (currentRequest === requestId) set({ settings, status: "ready", errorMessage: null });
    } catch (error) {
      if (currentRequest === requestId) set({ status: "error", errorMessage: message(error) });
    }
  },
  async update(changes) {
    const { projectId, mediaAssetId, settings } = get();
    const api = window.vibcut?.cropSettings;
    if (!projectId || !mediaAssetId || !settings || !api) return false;
    const previous = settings;
    const currentRequest = ++requestId;
    set({ settings: { ...settings, ...changes }, status: "saving", errorMessage: null });
    try {
      const saved = await api.update({ projectId, mediaAssetId, ...changes });
      if (currentRequest === requestId) set({ settings: saved, status: "ready", errorMessage: null });
      return currentRequest === requestId;
    } catch (error) {
      if (currentRequest === requestId) set({ settings: previous, status: "error", errorMessage: message(error) });
      return false;
    }
  }
}));

function message(error: unknown): string {
  return error instanceof Error ? error.message : "画面设置操作失败";
}
