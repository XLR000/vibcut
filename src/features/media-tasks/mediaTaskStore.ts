import { create } from "zustand";
import type { MediaTaskSummary } from "../../shared/media/types";

interface MediaTaskState {
  tasks: MediaTaskSummary[];
  projectId: string | null;
  status: "idle" | "loading" | "ready" | "error";
  errorMessage: string | null;
  clear: () => void;
  load: (projectId: string) => Promise<void>;
  start: (projectId: string, assetId: string, force?: boolean) => Promise<void>;
  cancel: (taskId: string) => Promise<void>;
  applyUpdate: (task: MediaTaskSummary) => void;
}

let taskListRequestId = 0;

export const useMediaTaskStore = create<MediaTaskState>((set) => ({
  tasks: [],
  projectId: null,
  status: "idle",
  errorMessage: null,

  clear() {
    taskListRequestId += 1;
    set({ tasks: [], projectId: null, status: "idle", errorMessage: null });
  },

  async load(projectId) {
    const api = window.vibcut?.mediaTasks;
    if (!api) {
      set({
        tasks: [],
        projectId,
        status: "error",
        errorMessage: "媒体任务服务未连接"
      });
      return;
    }
    const requestId = ++taskListRequestId;
    set({ tasks: [], projectId, status: "loading", errorMessage: null });
    try {
      const tasks = await api.list(projectId);
      if (requestId !== taskListRequestId) {
        return;
      }
      set({ tasks, projectId, status: "ready", errorMessage: null });
    } catch (error) {
      if (requestId !== taskListRequestId) {
        return;
      }
      set({ status: "error", errorMessage: getErrorMessage(error) });
    }
  },

  async start(projectId, assetId, force = false) {
    const api = window.vibcut?.mediaTasks;
    if (!api) {
      set({ errorMessage: "媒体任务服务未连接" });
      return;
    }
    try {
      set({ errorMessage: null });
      const task = await api.start({ projectId, assetId, force });
      useMediaTaskStore.getState().applyUpdate(task);
    } catch (error) {
      set({ errorMessage: getErrorMessage(error) });
    }
  },

  async cancel(taskId) {
    const api = window.vibcut?.mediaTasks;
    if (!api) {
      return;
    }
    try {
      const task = await api.cancel(taskId);
      useMediaTaskStore.getState().applyUpdate(task);
    } catch (error) {
      set({ errorMessage: getErrorMessage(error) });
    }
  },

  applyUpdate(task) {
    set((state) =>
      state.projectId !== task.projectId
        ? state
        : {
            tasks: [...state.tasks.filter((item) => item.id !== task.id), task],
            errorMessage: task.status === "failed" ? task.errorMessage : state.errorMessage
          }
    );
  }
}));

export function subscribeToMediaTasks(): () => void {
  return (
    window.vibcut?.mediaTasks.onUpdated((task) =>
      useMediaTaskStore.getState().applyUpdate(task)
    ) ?? (() => undefined)
  );
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "媒体任务失败";
}
