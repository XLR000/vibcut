export const IPC_CHANNELS = {
  APP_STATUS: "app:status",
  PROJECT_CREATE: "project:create",
  PROJECT_OPEN: "project:open",
  PROJECT_LIST_RECENT: "project:list-recent",
  PROJECT_REMOVE_RECENT: "project:remove-recent",
  PROJECT_DELETE: "project:delete",
  MEDIA_SELECT_IMPORT_FILES: "media:select-import-files",
  MEDIA_IMPORT: "media:import",
  MEDIA_LIST_PROJECT: "media:list-project",
  MEDIA_REMOVE_ASSET: "media:remove-asset",
  PROVIDER_LIST: "provider:list",
  PROVIDER_SAVE_DEFAULT: "provider:save-default"
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
