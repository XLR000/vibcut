import { contextBridge, ipcRenderer } from "electron";
import { IPC_CHANNELS } from "../src/shared/ipc/channels";
import type { AppStatus } from "../src/shared/ipc/types";

const vibcutApi = {
  getAppStatus: (): Promise<AppStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.APP_STATUS) as Promise<AppStatus>,
  projects: {
    create: (input?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_CREATE, input),
    open: (projectId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_OPEN, projectId),
    listRecent: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_LIST_RECENT),
    removeRecent: (projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_REMOVE_RECENT, projectId),
    delete: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_DELETE, input),
    updateSettings: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_UPDATE_SETTINGS, input)
  },
  media: {
    selectImportFiles: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_SELECT_IMPORT_FILES),
    importFiles: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_IMPORT, input),
    listProjectAssets: (projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MEDIA_LIST_PROJECT, projectId),
    removeAsset: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_REMOVE_ASSET, input)
  },
  mediaTasks: {
    start: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_TASK_START, input),
    cancel: (taskId: string) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_TASK_CANCEL, taskId),
    list: (projectId: string) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_TASK_LIST, projectId),
    onUpdated: (callback: (task: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, task: unknown) => callback(task);
      ipcRenderer.on(IPC_CHANNELS.MEDIA_TASK_UPDATED, listener);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.MEDIA_TASK_UPDATED, listener);
    }
  },
  transcripts: {
    get: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_GET, input),
    createFromSubtitle: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_CREATE_FROM_SUBTITLE, input),
    updateSegment: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_UPDATE_SEGMENT, input),
    start: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPTION_TASK_START, input),
    cancel: (taskId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPTION_TASK_CANCEL, taskId),
    listTasks: (projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPTION_TASK_LIST, projectId),
    onTaskUpdated: (callback: (task: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, task: unknown) => callback(task);
      ipcRenderer.on(IPC_CHANNELS.TRANSCRIPTION_TASK_UPDATED, listener);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.TRANSCRIPTION_TASK_UPDATED, listener);
    }
  },
  agent: {
    getState: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.AGENT_STATE_GET, input),
    start: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.AGENT_RUN_START, input),
    cancel: (runId: string) => ipcRenderer.invoke(IPC_CHANNELS.AGENT_RUN_CANCEL, runId),
    decidePermission: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.AGENT_PERMISSION_DECIDE, input),
    updateSuggestion: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.SUGGESTION_UPDATE, input),
    deleteSuggestion: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.SUGGESTION_DELETE, input),
    acceptLowRisk: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.SUGGESTION_ACCEPT_LOW_RISK, input),
    onUpdated: (callback: (snapshot: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, snapshot: unknown) => callback(snapshot);
      ipcRenderer.on(IPC_CHANNELS.AGENT_STATE_UPDATED, listener);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.AGENT_STATE_UPDATED, listener);
    }
  },
  timeline: {
    getState: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.TIMELINE_STATE_GET, input),
    apply: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.TIMELINE_APPLY, input),
    cancelApply: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.TIMELINE_APPLY_CANCEL, input),
    adjustBoundary: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.TIMELINE_ADJUST_BOUNDARY, input),
    deleteClip: (input: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.TIMELINE_DELETE_CLIP, input),
    undo: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.TIMELINE_UNDO, input),
    redo: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.TIMELINE_REDO, input)
  },
  subtitleTracks: {
    getState: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.SUBTITLE_TRACK_GET, input),
    updateTrack: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.SUBTITLE_TRACK_UPDATE, input),
    updateCue: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.SUBTITLE_CUE_UPDATE, input)
  },
  cropSettings: {
    getState: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.CROP_SETTINGS_GET, input),
    update: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.CROP_SETTINGS_UPDATE, input)
  },
  exports: {
    selectPath: (input?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_SELECT_PATH, input),
    start: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_START, input),
    list: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_LIST, input),
    cancel: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_CANCEL, input),
    retry: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_RETRY, input),
    openLocation: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_OPEN_LOCATION, input),
    onUpdated: (callback: (job: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, job: unknown) => callback(job);
      ipcRenderer.on(IPC_CHANNELS.EXPORT_UPDATED, listener);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.EXPORT_UPDATED, listener);
    }
  },
  skills: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.SKILL_LIST),
    import: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.SKILL_IMPORT, input),
    getDetail: (skillId: string) => ipcRenderer.invoke(IPC_CHANNELS.SKILL_DETAIL, skillId),
    update: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.SKILL_UPDATE, input),
    uninstall: (skillId: string) => ipcRenderer.invoke(IPC_CHANNELS.SKILL_UNINSTALL, skillId)
  },
  providers: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_LIST),
    configure: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_CONFIGURE, input),
    testConnection: (providerId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_TEST, providerId),
    clearCredential: (providerId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_CLEAR_CREDENTIAL, providerId),
    refreshStatuses: () => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_REFRESH)
  }
};

contextBridge.exposeInMainWorld("vibcut", vibcutApi);
