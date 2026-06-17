import { contextBridge, ipcRenderer } from "electron";
import { IPC_CHANNELS } from "../src/shared/ipc/channels";
import type { AppStatus } from "../src/shared/ipc/types";

const vibcutApi = {
  getAppStatus: (): Promise<AppStatus> => ipcRenderer.invoke(IPC_CHANNELS.APP_STATUS) as Promise<AppStatus>
};

contextBridge.exposeInMainWorld("vibcut", vibcutApi);
