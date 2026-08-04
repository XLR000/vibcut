export type TimelineOperation =
  | "initial_state"
  | "apply_suggestions"
  | "adjust_boundary"
  | "delete_clip";

export interface TimelineClipSummary {
  id: string;
  timelineId: string;
  sourceAssetId: string;
  sourceStartMs: number;
  sourceEndMs: number;
  outputStartMs: number;
  outputEndMs: number;
  position: number;
}

export interface TimelineSubtitleClipSummary {
  id: string;
  transcriptSegmentId: string;
  text: string;
  sourceStartMs: number;
  sourceEndMs: number;
  outputStartMs: number;
  outputEndMs: number;
}

export interface TimelineSummary {
  id: string;
  projectId: string;
  mediaAssetId: string;
  sourceDurationMs: number;
  outputDurationMs: number;
  currentVersionId: string;
  clips: TimelineClipSummary[];
  subtitles: TimelineSubtitleClipSummary[];
  canUndo: boolean;
  canRedo: boolean;
  updatedAt: number;
}

export interface GetTimelineInput {
  projectId: string;
  mediaAssetId: string;
}

export interface ApplySuggestionsInput extends GetTimelineInput {
  selectedSuggestionIds: string[];
}

export interface AdjustClipBoundaryInput {
  projectId: string;
  timelineId: string;
  clipId: string;
  edge: "start" | "end";
  deltaMs: number;
}

export interface DeleteTimelineClipInput {
  projectId: string;
  timelineId: string;
  clipId: string;
}

export interface TimelineHistoryInput {
  projectId: string;
  timelineId: string;
}
