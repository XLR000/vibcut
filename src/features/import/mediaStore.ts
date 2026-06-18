import { create } from "zustand";
import { useProjectStore } from "../projects/projectStore";
import type { MediaAssetSummary } from "../../shared/media/types";

interface MediaState {
  assets: MediaAssetSummary[];
  status: "idle" | "loading" | "selecting" | "importing" | "removing" | "ready" | "error";
  errorMessage: string | null;
  clearAssets: () => void;
  loadProjectAssets: (projectId: string) => Promise<void>;
  selectAndImportFiles: () => Promise<void>;
  importFilePaths: (filePaths: string[]) => Promise<void>;
  removeAsset: (assetId: string) => Promise<void>;
}

let projectAssetsRequestId = 0;

export const useMediaStore = create<MediaState>((set) => ({
  assets: [],
  status: "idle",
  errorMessage: null,

  clearAssets() {
    projectAssetsRequestId += 1;
    set({ assets: [], status: "idle", errorMessage: null });
  },

  async loadProjectAssets(projectId: string) {
    const api = window.vibcut?.media;
    if (!api) {
      set({ assets: [], status: "error", errorMessage: "媒体服务未连接" });
      return;
    }

    const requestId = ++projectAssetsRequestId;
    set({ assets: [], status: "loading", errorMessage: null });
    try {
      const assets = await api.listProjectAssets(projectId);
      if (
        requestId !== projectAssetsRequestId ||
        useProjectStore.getState().currentProject?.id !== projectId
      ) {
        return;
      }

      set({ assets, status: "ready", errorMessage: null });
    } catch (error) {
      if (
        requestId !== projectAssetsRequestId ||
        useProjectStore.getState().currentProject?.id !== projectId
      ) {
        return;
      }

      set({ assets: [], status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async selectAndImportFiles() {
    const api = window.vibcut?.media;
    if (!api) {
      set({ status: "error", errorMessage: "媒体服务未连接" });
      return;
    }

    set({ status: "selecting", errorMessage: null });
    try {
      const result = await api.selectImportFiles();
      if (result.filePaths.length === 0) {
        set({ status: "idle" });
        return;
      }

      await useMediaStore.getState().importFilePaths(result.filePaths);
    } catch (error) {
      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async importFilePaths(filePaths: string[]) {
    const api = window.vibcut?.media;
    if (!api) {
      set({ status: "error", errorMessage: "媒体服务未连接" });
      return;
    }

    set({ status: "importing", errorMessage: null });
    let projectId: string | null = null;
    try {
      const project = await ensureCurrentProject();
      if (!project) {
        set({ status: "error", errorMessage: "无法创建项目" });
        return;
      }
      projectId = project.id;

      const importedAssets = await api.importFiles({ projectId: project.id, filePaths });
      if (useProjectStore.getState().currentProject?.id !== project.id) {
        return;
      }

      set((state) => ({
        assets: [...state.assets, ...importedAssets],
        status: "ready",
        errorMessage: null
      }));
    } catch (error) {
      if (projectId && useProjectStore.getState().currentProject?.id !== projectId) {
        return;
      }

      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async removeAsset(assetId: string) {
    const api = window.vibcut?.media;
    if (!api) {
      set({ status: "error", errorMessage: "媒体服务未连接" });
      return;
    }

    const project = useProjectStore.getState().currentProject;
    if (!project) {
      set({ status: "error", errorMessage: "没有可移除素材的当前项目" });
      return;
    }

    set({ status: "removing", errorMessage: null });
    try {
      await api.removeAsset({ projectId: project.id, assetId });
      if (useProjectStore.getState().currentProject?.id !== project.id) {
        return;
      }

      set((state) => ({
        assets: state.assets.filter((asset) => asset.id !== assetId),
        status: "ready",
        errorMessage: null
      }));
    } catch (error) {
      if (useProjectStore.getState().currentProject?.id !== project.id) {
        return;
      }

      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  }
}));

async function ensureCurrentProject() {
  const projectState = useProjectStore.getState();
  return projectState.currentProject ?? projectState.createProject();
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "素材操作失败";
}
