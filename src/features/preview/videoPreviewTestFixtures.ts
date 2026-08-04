import type { TimelineSummary } from "../../shared/timeline/types";

export function resultTimeline(): TimelineSummary {
  return {
    id: "timeline-preview",
    projectId: "project-preview",
    mediaAssetId: "asset-preview",
    sourceDurationMs: 60_000,
    outputDurationMs: 4_000,
    currentVersionId: "version-preview",
    clips: [
      {
        id: "clip-1",
        timelineId: "timeline-preview",
        sourceAssetId: "asset-preview",
        sourceStartMs: 0,
        sourceEndMs: 2_000,
        outputStartMs: 0,
        outputEndMs: 2_000,
        position: 0
      },
      {
        id: "clip-2",
        timelineId: "timeline-preview",
        sourceAssetId: "asset-preview",
        sourceStartMs: 4_000,
        sourceEndMs: 6_000,
        outputStartMs: 2_000,
        outputEndMs: 4_000,
        position: 1
      }
    ],
    subtitles: [],
    canUndo: true,
    canRedo: false,
    updatedAt: 1
  };
}
