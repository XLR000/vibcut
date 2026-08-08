import { create } from "zustand";
import type { ExportJobSummary, StartExportInput } from "../../shared/export/types";

interface ExportState {
  projectId: string | null;
  mediaAssetId: string | null;
  jobs: ExportJobSummary[];
  status: "idle" | "loading" | "starting" | "ready" | "error";
  errorMessage: string | null;
  clear: () => void;
  load: (projectId: string, mediaAssetId: string) => Promise<void>;
  start: (input: StartExportInput) => Promise<boolean>;
  cancel: (jobId: string) => Promise<void>;
  retry: (jobId: string, overwriteExisting?: boolean) => Promise<void>;
  openLocation: (jobId: string) => Promise<void>;
  applyUpdate: (job: ExportJobSummary) => void;
}

let requestId = 0;

export const useExportStore = create<ExportState>((set, get) => ({
  projectId: null,
  mediaAssetId: null,
  jobs: [],
  status: "idle",
  errorMessage: null,
  clear() {
    requestId += 1;
    set({ projectId: null, mediaAssetId: null, jobs: [], status: "idle", errorMessage: null });
  },
  async load(projectId, mediaAssetId) {
    const api = window.vibcut?.exports;
    const currentRequest = ++requestId;
    set({ projectId, mediaAssetId, jobs: [], status: "loading", errorMessage: null });
    if (!api) return set({ status: "error", errorMessage: "导出服务未连接" });
    try {
      const jobs = await api.list({ projectId, mediaAssetId });
      if (currentRequest === requestId) set({ jobs, status: "ready", errorMessage: null });
    } catch (error) {
      if (currentRequest === requestId) set({ status: "error", errorMessage: message(error) });
    }
  },
  async start(input) {
    const api = window.vibcut?.exports;
    if (!api) return false;
    set({ status: "starting", errorMessage: null });
    try {
      const job = await api.start(input);
      get().applyUpdate(job);
      set({ status: "ready" });
      return true;
    } catch (error) {
      set({ status: "error", errorMessage: message(error) });
      return false;
    }
  },
  async cancel(jobId) {
    const api = window.vibcut?.exports;
    if (!api) return;
    try {
      const job = await api.cancel({ jobId });
      get().applyUpdate(job);
    } catch (error) {
      set({ status: "error", errorMessage: message(error) });
    }
  },
  async retry(jobId, overwriteExisting = false) {
    const api = window.vibcut?.exports;
    if (!api) return;
    try {
      const job = await api.retry({ jobId, overwriteExisting });
      get().applyUpdate(job);
      set({ status: "ready", errorMessage: null });
    } catch (error) {
      set({ status: "error", errorMessage: message(error) });
    }
  },
  async openLocation(jobId) {
    try {
      await window.vibcut?.exports?.openLocation({ jobId });
    } catch (error) {
      set({ status: "error", errorMessage: message(error) });
    }
  },
  applyUpdate(job) {
    set((state) => state.projectId !== job.projectId || state.mediaAssetId !== job.mediaAssetId
      ? state
      : {
          jobs: [job, ...state.jobs.filter((item) => item.id !== job.id)]
            .sort((left, right) => right.updatedAt - left.updatedAt),
          errorMessage: job.status === "failed" ? job.errorMessage : state.errorMessage
        });
  }
}));

export function subscribeToExportJobs(): () => void {
  return window.vibcut?.exports?.onUpdated((job) => useExportStore.getState().applyUpdate(job))
    ?? (() => undefined);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "导出操作失败";
}
