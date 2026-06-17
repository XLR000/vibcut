import type {
  CreateProjectInput,
  DeleteProjectInput,
  ProjectSummary
} from "../projects/types";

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

export interface VibCutApi {
  getAppStatus: () => Promise<AppStatus>;
  projects: ProjectApi;
}
