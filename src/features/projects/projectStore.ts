import { create } from "zustand";
import type { ProjectSummary } from "../../shared/projects/types";

interface ProjectState {
  currentProject: ProjectSummary | null;
  draftTargetAspectRatio: ProjectSummary["settings"]["targetAspectRatio"];
  recentProjects: ProjectSummary[];
  status: "idle" | "loading" | "ready" | "error";
  errorMessage: string | null;
  loadRecentProjects: () => Promise<void>;
  createProject: () => Promise<ProjectSummary | null>;
  openProject: (projectId: string) => Promise<void>;
  removeRecentProject: (projectId: string) => Promise<void>;
  deleteProject: (projectId: string, deleteFiles: boolean) => Promise<void>;
  setCloudAiEnabled: (enabled: boolean) => Promise<void>;
  setTargetAspectRatio: (targetAspectRatio: ProjectSummary["settings"]["targetAspectRatio"]) => void;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  currentProject: null,
  draftTargetAspectRatio: "16:9",
  recentProjects: [],
  status: "idle",
  errorMessage: null,

  async loadRecentProjects() {
    const api = getProjectApi();
    if (!api) {
      set({ status: "error", errorMessage: "项目服务未连接" });
      return;
    }

    set({ status: "loading", errorMessage: null });
    try {
      const recentProjects = await api.listRecent();
      set({ recentProjects, status: "ready" });
    } catch (error) {
      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async createProject() {
    const api = getProjectApi();
    if (!api) {
      set({ status: "error", errorMessage: "项目服务未连接" });
      return null;
    }

    set({ status: "loading", errorMessage: null });
    try {
      const project = await api.create({
        settings: { targetAspectRatio: get().draftTargetAspectRatio }
      });
      const recentProjects = await api.listRecent();
      set({ currentProject: project, recentProjects, status: "ready" });
      return project;
    } catch (error) {
      set({ status: "error", errorMessage: getErrorMessage(error) });
      return null;
    }
  },

  async openProject(projectId: string) {
    const api = getProjectApi();
    if (!api) {
      set({ status: "error", errorMessage: "项目服务未连接" });
      return;
    }

    set({ status: "loading", errorMessage: null });
    try {
      const project = await api.open(projectId);
      const recentProjects = await api.listRecent();
      set({ currentProject: project, recentProjects, status: "ready" });
    } catch (error) {
      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async removeRecentProject(projectId: string) {
    const api = getProjectApi();
    if (!api) {
      set({ status: "error", errorMessage: "项目服务未连接" });
      return;
    }

    await api.removeRecent(projectId);
    const recentProjects = get().recentProjects.filter((project) => project.id !== projectId);
    set({ recentProjects });
  },

  async deleteProject(projectId: string, deleteFiles: boolean) {
    const api = getProjectApi();
    if (!api) {
      set({ status: "error", errorMessage: "项目服务未连接" });
      return;
    }

    set({ status: "loading", errorMessage: null });
    try {
      await api.delete({ projectId, deleteFiles });
      const recentProjects = await api.listRecent();
      set((state) => ({
        currentProject: state.currentProject?.id === projectId ? null : state.currentProject,
        recentProjects,
        status: "ready"
      }));
    } catch (error) {
      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async setCloudAiEnabled(enabled: boolean) {
    const api = getProjectApi();
    const project = get().currentProject;
    if (!api) {
      set({ status: "error", errorMessage: "项目服务未连接" });
      return;
    }
    if (!project) {
      set({ status: "error", errorMessage: "请先打开项目" });
      return;
    }

    set({ status: "loading", errorMessage: null });
    try {
      const currentProject = await api.updateSettings({
        projectId: project.id,
        settings: { cloudAiEnabled: enabled }
      });
      if (get().currentProject?.id === project.id) {
        set({ currentProject, status: "ready", errorMessage: null });
      }
    } catch (error) {
      if (get().currentProject?.id === project.id) {
        set({ status: "error", errorMessage: getErrorMessage(error) });
      }
    }
  },

  setTargetAspectRatio(targetAspectRatio) {
    const previous = get().currentProject;
    set((state) => ({
      currentProject: state.currentProject
        ? {
            ...state.currentProject,
            settings: { ...state.currentProject.settings, targetAspectRatio }
          }
        : state.currentProject,
      draftTargetAspectRatio: targetAspectRatio
    }));
    if (previous) {
      void getProjectApi()?.updateSettings({
        projectId: previous.id,
        settings: { targetAspectRatio }
      }).then((currentProject) => {
        if (get().currentProject?.id === currentProject.id) set({ currentProject });
      }).catch((error: unknown) => {
        if (get().currentProject?.id === previous.id) {
          set({ currentProject: previous, errorMessage: getErrorMessage(error), status: "error" });
        }
      });
    }
  }
}));

function getProjectApi() {
  return window.vibcut?.projects;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "项目操作失败";
}
