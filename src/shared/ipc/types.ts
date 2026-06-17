import type {
  CreateProjectInput,
  DeleteProjectInput,
  ProjectSummary
} from "../projects/types";
import type {
  ImportMediaInput,
  MediaAssetSummary,
  SelectImportFilesResult
} from "../media/types";
import type { ProviderConfigSummary, SaveProviderConfigInput } from "../providers/types";

export interface AppStatus {
  name: string;
  version: string;
  platform: NodeJS.Platform;
}

export interface ProjectApi {
  create: (input?: CreateProjectInput) => Promise<ProjectSummary>;
  open: (projectId: string) => Promise<ProjectSummary>;
  listRecent: () => Promise<ProjectSummary[]>;
  removeRecent: (projectId: string) => Promise<void>;
  delete: (input: DeleteProjectInput) => Promise<void>;
}

export interface MediaApi {
  selectImportFiles: () => Promise<SelectImportFilesResult>;
  importFiles: (input: ImportMediaInput) => Promise<MediaAssetSummary[]>;
  listProjectAssets: (projectId: string) => Promise<MediaAssetSummary[]>;
}

export interface ProviderApi {
  list: () => Promise<ProviderConfigSummary[]>;
  saveDefault: (input: SaveProviderConfigInput) => Promise<ProviderConfigSummary>;
}

export interface VibCutApi {
  getAppStatus: () => Promise<AppStatus>;
  projects: ProjectApi;
  media: MediaApi;
  providers: ProviderApi;
}
