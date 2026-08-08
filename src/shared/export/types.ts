export type ExportResolution = "1080p" | "4k" | "source" | "custom";
export type ExportAspectRatio = "16:9" | "9:16" | "1:1";
export type ExportStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export type ExportPhase = "preparing" | "rendering" | "finalizing" | "completed";

export interface ExportJobSummary {
  id: string;
  projectId: string;
  mediaAssetId: string;
  timelineId: string;
  status: ExportStatus;
  resolution: ExportResolution;
  aspectRatio: ExportAspectRatio;
  width: number;
  height: number;
  includeSubtitles: boolean;
  outputPath: string;
  progress: number;
  phase: ExportPhase;
  message: string;
  errorMessage: string | null;
  elapsedMs: number;
  estimatedRemainingMs: number | null;
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  completedAt: number | null;
}

export interface StartExportInput {
  projectId: string;
  mediaAssetId: string;
  resolution: ExportResolution;
  aspectRatio: ExportAspectRatio;
  customWidth?: number;
  customHeight?: number;
  includeSubtitles: boolean;
  outputPath: string;
  overwriteExisting?: boolean;
}

export interface ListExportJobsInput {
  projectId: string;
  mediaAssetId: string;
}

export interface ExportJobActionInput {
  jobId: string;
  overwriteExisting?: boolean;
}

export interface SelectExportPathInput {
  defaultName?: string;
}

export interface SelectExportPathResult {
  filePath: string | null;
  exists: boolean;
}

export interface CreateExportJobInput {
  projectId: string;
  mediaAssetId: string;
  timelineId: string;
  resolution: ExportResolution;
  aspectRatio: ExportAspectRatio;
  width: number;
  height: number;
  includeSubtitles: boolean;
  outputPath: string;
}
