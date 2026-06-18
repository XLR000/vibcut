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
    delete: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_DELETE, input)
  },
  media: {
    selectImportFiles: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_SELECT_IMPORT_FILES),
    importFiles: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_IMPORT, input),
    listProjectAssets: (projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MEDIA_LIST_PROJECT, projectId),
    removeAsset: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_REMOVE_ASSET, input)
  },
  providers: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_LIST),
    saveDefault: (input: unknown) => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_SAVE_DEFAULT, input)
  }
};

contextBridge.exposeInMainWorld("vibcut", vibcutApi);
