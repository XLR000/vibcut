export interface TranscriptSummary {
  id: string;
  projectId: string;
  mediaAssetId: string;
  sourceAssetId: string | null;
  language: string | null;
  confidence: number | null;
  createdAt: number;
  updatedAt: number;
  segments: TranscriptSegmentSummary[];
}

export interface TranscriptSegmentSummary {
  id: string;
  transcriptId: string;
  startMs: number;
  endMs: number;
  text: string;
  confidence: number | null;
  position: number;
}

export interface CreateTranscriptFromSubtitleInput {
  projectId: string;
  subtitleAssetId: string;
  mediaAssetId: string;
}

export interface GetTranscriptInput {
  projectId: string;
  mediaAssetId: string;
}

export interface UpdateTranscriptSegmentInput {
  projectId: string;
  segmentId: string;
  text: string;
}

export interface StartTranscriptionInput {
  projectId: string;
  mediaAssetId: string;
  providerId: string;
  cloudConsent: boolean;
}

export type TranscriptionTaskStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface TranscriptionTaskSummary {
  id: string;
  projectId: string;
  mediaAssetId: string;
  providerId: string;
  status: TranscriptionTaskStatus;
  progress: number;
  message: string;
  errorMessage: string | null;
  transcriptId: string | null;
  createdAt: number;
  updatedAt: number;
}
