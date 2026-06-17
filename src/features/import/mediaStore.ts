import { create } from "zustand";
import { useProjectStore } from "../projects/projectStore";
import type { MediaAssetSummary } from "../../shared/media/types";

interface MediaState {
  assets: MediaAssetSummary[];
  status: "idle" | "selecting" | "importing" | "ready" | "error";
  errorMessage: string | null;
  selectAndImportFiles: () => Promise<void>;
  importFilePaths: (filePaths: string[]) => Promise<void>;
}

export const useMediaStore = create<MediaState>((set) => ({
  assets: [],
  status: "idle",
  errorMessage: null,

  async selectAndImportFiles() {
    const api = window.vibcut?.media;
    if (!api) {
      set({ status: "error", errorMessage: "媒体服务未连接" });
      return;
    }

    set({ status: "selecting", errorMessage: null });
    const result = await api.selectImportFiles();
    if (result.filePaths.length === 0) {
      set({ status: "idle" });
      return;
    }

    await useMediaStore.getState().importFilePaths(result.filePaths);
  },

  async importFilePaths(filePaths: string[]) {
    const api = window.vibcut?.media;
    if (!api) {
      set({ status: "error", errorMessage: "媒体服务未连接" });
      return;
    }

    set({ status: "importing", errorMessage: null });
    try {
      const project = await ensureCurrentProject();
      if (!project) {
        set({ status: "error", errorMessage: "无法创建项目" });
        return;
      }

      const importedAssets = await api.importFiles({ projectId: project.id, filePaths });
      set((state) => ({
        assets: [...state.assets, ...importedAssets],
        status: "ready",
        errorMessage: null
      }));
    } catch (error) {
      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  }
}));

async function ensureCurrentProject() {
  const projectState = useProjectStore.getState();
  return projectState.currentProject ?? projectState.createProject();
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "素材导入失败";
}
