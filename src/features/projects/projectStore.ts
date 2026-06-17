import { create } from "zustand";
import type { ProjectSummary } from "../../shared/projects/types";

interface ProjectState {
  currentProject: ProjectSummary | null;
  recentProjects: ProjectSummary[];
  status: "idle" | "loading" | "ready" | "error";
  errorMessage: string | null;
  loadRecentProjects: () => Promise<void>;
  createProject: () => Promise<ProjectSummary | null>;
  openProject: (projectId: string) => Promise<void>;
  removeRecentProject: (projectId: string) => Promise<void>;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  currentProject: null,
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
      const project = await api.create();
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
  }
}));

function getProjectApi() {
  return window.vibcut?.projects;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "项目操作失败";
}
