import type { CropSettingsSummary } from "../../../src/shared/aspect/types";
import type {
  TimelineClipSummary,
  TimelineSubtitleClipSummary
} from "../../../src/shared/timeline/types";

export interface RenderSnapshot {
  timelineId: string;
  currentVersionId: string;
  outputDurationMs: number;
  clips: TimelineClipSummary[];
  subtitles: TimelineSubtitleClipSummary[];
  crop: Pick<CropSettingsSummary, "cropX" | "cropY" | "cropScale">;
}

export function serializeRenderSnapshot(snapshot: RenderSnapshot): string {
  return JSON.stringify(snapshot);
}

export function parseRenderSnapshot(value: string): RenderSnapshot {
  const snapshot = JSON.parse(value) as RenderSnapshot;
  if (
    !snapshot.timelineId || !snapshot.currentVersionId || snapshot.outputDurationMs <= 0 ||
    !Array.isArray(snapshot.clips) || snapshot.clips.length === 0 ||
    !Array.isArray(snapshot.subtitles) || !snapshot.crop
  ) {
    throw new Error("导出渲染快照损坏，请重新创建任务");
  }
  return snapshot;
}
