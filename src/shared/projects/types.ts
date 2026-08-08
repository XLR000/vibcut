export interface ProjectSettings {
  targetAspectRatio: "16:9" | "9:16" | "1:1";
  cloudAiEnabled: boolean;
}

export interface ProjectSummary {
  id: string;
  name: string;
  projectPath: string;
  settings: ProjectSettings;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt?: number;
}

export interface CreateProjectInput {
  name?: string;
  settings?: Partial<ProjectSettings>;
}

export interface DeleteProjectInput {
  projectId: string;
  deleteFiles: boolean;
}

export interface UpdateProjectSettingsInput {
  projectId: string;
  settings: Partial<ProjectSettings>;
}

export interface ProjectWorkspacePaths {
  mediaDir: string;
  analysisDir: string;
  timelinesDir: string;
  exportsDir: string;
  cacheDir: string;
}
