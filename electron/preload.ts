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
  }
};

contextBridge.exposeInMainWorld("vibcut", vibcutApi);
