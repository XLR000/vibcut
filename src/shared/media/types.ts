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
  createdAt: number;
}

export interface ImportMediaInput {
  projectId: string;
  filePaths: string[];
}

export interface SelectImportFilesResult {
  filePaths: string[];
}
