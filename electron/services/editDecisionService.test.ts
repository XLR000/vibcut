import { describe, expect, it } from "vitest";
import type { ClipSuggestionSummary } from "../../src/shared/agent/types";
import { EditDecisionService } from "./editDecisionService";

describe("EditDecisionService", () => {
  it("merges overlapping removals and creates compressed retained clips", () => {
    let index = 0;
    const clips = new EditDecisionService(() => `clip-${++index}`).createClips({
      timelineId: "timeline-1",
      sourceAssetId: "video-1",
      durationMs: 10_000,
      suggestions: [suggestion("a", 1_000, 2_500), suggestion("b", 2_000, 4_000)]
    });

    expect(clips).toEqual([
      expect.objectContaining({ sourceStartMs: 0, sourceEndMs: 1_000, outputStartMs: 0, outputEndMs: 1_000 }),
      expect.objectContaining({ sourceStartMs: 4_000, sourceEndMs: 10_000, outputStartMs: 1_000, outputEndMs: 7_000 })
    ]);
  });

  it("keeps the complete source when no suggestion is selected", () => {
    const [clip] = new EditDecisionService(() => "clip-1").createClips({
      timelineId: "timeline-1",
      sourceAssetId: "video-1",
      durationMs: 5_000,
      suggestions: []
    });

    expect(clip).toEqual(expect.objectContaining({
      sourceStartMs: 0,
      sourceEndMs: 5_000,
      outputEndMs: 5_000
    }));
  });
});

function suggestion(id: string, startMs: number, endMs: number): ClipSuggestionSummary {
  return {
    id,
    projectId: "project-1",
    mediaAssetId: "video-1",
    analysisResultId: null,
    startMs,
    endMs,
    originalText: id,
    action: "remove_phrase",
    reason: "测试",
    riskLevel: "low",
    selected: true,
    status: "pending",
    createdAt: 1,
    updatedAt: 1
  };
}
