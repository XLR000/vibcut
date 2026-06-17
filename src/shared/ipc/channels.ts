export const IPC_CHANNELS = {
  APP_STATUS: "app:status"
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
