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
  MEDIA_TASK_START: "media-task:start",
  MEDIA_TASK_CANCEL: "media-task:cancel",
  MEDIA_TASK_LIST: "media-task:list",
  MEDIA_TASK_UPDATED: "media-task:updated",
  TRANSCRIPT_GET: "transcript:get",
  TRANSCRIPT_CREATE_FROM_SUBTITLE: "transcript:create-from-subtitle",
  TRANSCRIPT_UPDATE_SEGMENT: "transcript:update-segment",
  TRANSCRIPTION_TASK_START: "transcription-task:start",
  TRANSCRIPTION_TASK_CANCEL: "transcription-task:cancel",
  TRANSCRIPTION_TASK_LIST: "transcription-task:list",
  TRANSCRIPTION_TASK_UPDATED: "transcription-task:updated",
  PROVIDER_LIST: "provider:list",
  PROVIDER_SAVE_DEFAULT: "provider:save-default"
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
