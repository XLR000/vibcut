import { create } from "zustand";
import type {
  TranscriptSummary,
  TranscriptionTaskSummary
} from "../../shared/transcripts/types";

interface TranscriptState {
  transcript: TranscriptSummary | null;
  tasks: TranscriptionTaskSummary[];
  projectId: string | null;
  mediaAssetId: string | null;
  status: "idle" | "loading" | "creating" | "saving" | "ready" | "error";
  errorMessage: string | null;
  clear: () => void;
  load: (projectId: string, mediaAssetId: string) => Promise<void>;
  createFromSubtitle: (projectId: string, subtitleAssetId: string, mediaAssetId: string) => Promise<void>;
  startTranscription: (projectId: string, mediaAssetId: string) => Promise<void>;
  cancelTranscription: (taskId: string) => Promise<void>;
  applyTaskUpdate: (task: TranscriptionTaskSummary) => void;
  updateSegment: (projectId: string, segmentId: string, text: string) => Promise<boolean>;
}

let requestId = 0;
const segmentSaveVersions = new Map<string, number>();

export const useTranscriptStore = create<TranscriptState>((set) => ({
  transcript: null,
  tasks: [],
  projectId: null,
  mediaAssetId: null,
  status: "idle",
  errorMessage: null,
  clear() {
    requestId += 1;
    set({
      transcript: null,
      tasks: [],
      projectId: null,
      mediaAssetId: null,
      status: "idle",
      errorMessage: null
    });
  },
  async load(projectId, mediaAssetId) {
    const api = window.vibcut?.transcripts;
    const currentRequest = ++requestId;
    set({ transcript: null, projectId, mediaAssetId, status: "loading", errorMessage: null });
    try {
      const [transcript, tasks] = await Promise.all([
        api?.get({ projectId, mediaAssetId }),
        api?.listTasks(projectId)
      ]);
      if (currentRequest === requestId) {
        set({
          transcript: transcript ?? null,
          tasks: tasks ?? [],
          projectId,
          mediaAssetId,
          status: "ready"
        });
      }
    } catch (error) {
      if (currentRequest === requestId) set({ status: "error", errorMessage: getMessage(error) });
    }
  },
  async createFromSubtitle(projectId, subtitleAssetId, mediaAssetId) {
    try {
      set((state) => ({
        projectId: state.projectId ?? projectId,
        mediaAssetId: state.mediaAssetId ?? mediaAssetId,
        status: "creating",
        errorMessage: null
      }));
      const transcript = await window.vibcut?.transcripts.createFromSubtitle({
        projectId,
        subtitleAssetId,
        mediaAssetId
      });
      if (transcript) {
        set((state) =>
          state.projectId === projectId && state.mediaAssetId === mediaAssetId
            ? { transcript, status: "ready" }
            : { status: "ready" }
        );
      }
    } catch (error) {
      set({ status: "error", errorMessage: getMessage(error) });
    }
  },
  async startTranscription(projectId, mediaAssetId) {
    try {
      set((state) => ({
        projectId: state.projectId ?? projectId,
        mediaAssetId: state.mediaAssetId ?? mediaAssetId,
        status: "creating",
        errorMessage: null
      }));
      const task = await window.vibcut?.transcripts.start({
        projectId,
        mediaAssetId,
        providerId: "local-whisper",
        cloudConsent: false
      });
      if (task) useTranscriptStore.getState().applyTaskUpdate(task);
    } catch (error) {
      set({ status: "error", errorMessage: getMessage(error) });
    }
  },
  async cancelTranscription(taskId) {
    try {
      const task = await window.vibcut?.transcripts.cancel(taskId);
      if (task) useTranscriptStore.getState().applyTaskUpdate(task);
    } catch (error) {
      set({ status: "error", errorMessage: getMessage(error) });
    }
  },
  applyTaskUpdate(task) {
    set((state) => {
      if (state.projectId !== task.projectId) return state;
      return {
        tasks: [...state.tasks.filter((item) => item.id !== task.id), task],
        status:
          task.status === "running" || task.status === "queued"
            ? "creating"
            : task.status === "failed"
              ? "error"
              : "ready",
        errorMessage: task.status === "failed" ? task.errorMessage : null
      };
    });
    if (task.status === "succeeded") {
      void window.vibcut?.transcripts
        .get({ projectId: task.projectId, mediaAssetId: task.mediaAssetId })
        .then((transcript) => {
          const state = useTranscriptStore.getState();
          if (
            state.projectId === task.projectId &&
            state.mediaAssetId === task.mediaAssetId
          ) {
            set({ transcript, status: "ready", errorMessage: null });
          }
        })
        .catch((error: unknown) =>
          set({ status: "error", errorMessage: getMessage(error) })
        );
    }
  },
  async updateSegment(projectId, segmentId, text) {
    const version = (segmentSaveVersions.get(segmentId) ?? 0) + 1;
    segmentSaveVersions.set(segmentId, version);
    try {
      set({ status: "saving", errorMessage: null });
      const segment = await window.vibcut?.transcripts.updateSegment({ projectId, segmentId, text });
      if (segment && segmentSaveVersions.get(segmentId) === version) {
        set((state) => ({
          transcript: state.transcript
            ? {
                ...state.transcript,
                segments: state.transcript.segments.map((item) =>
                  item.id === segment.id ? segment : item
                )
              }
            : null,
          status: "ready"
        }));
        return true;
      }
    } catch (error) {
      if (segmentSaveVersions.get(segmentId) === version) {
        set({ status: "error", errorMessage: getMessage(error) });
        return false;
      }
      return true;
    }
    return segmentSaveVersions.get(segmentId) !== version;
  }
}));

export function subscribeToTranscriptionTasks(): () => void {
  return (
    window.vibcut?.transcripts.onTaskUpdated((task) =>
      useTranscriptStore.getState().applyTaskUpdate(task)
    ) ?? (() => undefined)
  );
}

function getMessage(error: unknown): string {
  return error instanceof Error ? error.message : "字幕稿操作失败";
}
