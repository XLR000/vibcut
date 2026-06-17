export const IPC_CHANNELS = {
  APP_STATUS: "app:status",
  PROJECT_CREATE: "project:create",
  PROJECT_OPEN: "project:open",
  PROJECT_LIST_RECENT: "project:list-recent",
  PROJECT_REMOVE_RECENT: "project:remove-recent",
  PROJECT_DELETE: "project:delete"
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
