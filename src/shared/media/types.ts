export type MediaFileType = "video" | "subtitle";

export interface MediaAssetSummary {
  id: string;
  projectId: string;
  sourcePath: string;
  workingCopyPath: string;
  fileName: string;
  fileType: MediaFileType;
  mimeType: string;
  sizeBytes: number;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  createdAt: number;
}

export interface MediaMetadata {
  durationMs: number;
  width: number | null;
  height: number | null;
}

export interface ImportMediaInput {
  projectId: string;
  filePaths: string[];
}

export interface RemoveMediaAssetInput {
  projectId: string;
  assetId: string;
}

export interface SelectImportFilesResult {
  filePaths: string[];
}

export type MediaTaskStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface PrepareMediaInput {
  projectId: string;
  assetId: string;
  force?: boolean;
}

export interface MediaTaskSummary {
  id: string;
  projectId: string;
  assetId: string;
  type: "prepare-preview";
  status: MediaTaskStatus;
  progress: number;
  message: string;
  errorMessage: string | null;
  previewUrl: string | null;
  createdAt: number;
  updatedAt: number;
}
