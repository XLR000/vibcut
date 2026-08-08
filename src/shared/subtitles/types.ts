export type SubtitleStyle = "basic";

export interface SubtitleCueSummary {
  id: string;
  transcriptSegmentId: string;
  text: string;
  originalText: string;
  startMs: number;
  endMs: number;
  confidence: number | null;
  hidden: boolean;
}

export interface SubtitleTrackSummary {
  id: string;
  projectId: string;
  mediaAssetId: string;
  transcriptId: string;
  enabled: boolean;
  style: SubtitleStyle;
  cues: SubtitleCueSummary[];
  updatedAt: number;
}

export interface GetSubtitleTrackInput {
  projectId: string;
  mediaAssetId: string;
}

export interface UpdateSubtitleTrackInput extends GetSubtitleTrackInput {
  enabled?: boolean;
  style?: SubtitleStyle;
}

export interface UpdateSubtitleCueInput {
  projectId: string;
  cueId: string;
  text?: string;
  hidden?: boolean;
  restoreOriginal?: boolean;
}
