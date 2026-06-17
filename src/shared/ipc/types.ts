export interface AppStatus {
  name: string;
  version: string;
  platform: NodeJS.Platform;
}

export interface VibCutApi {
  getAppStatus: () => Promise<AppStatus>;
}
