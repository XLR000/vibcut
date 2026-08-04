import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VibCutApi } from "../../shared/ipc/types";
import type { TimelineSummary } from "../../shared/timeline/types";
import { useTimelineEditorStore } from "./timelineEditorStore";

beforeEach(() => {
  useTimelineEditorStore.getState().clear();
  window.vibcut = {
    timeline: {
      getState: vi.fn().mockResolvedValue(timeline("version-1")),
      apply: vi.fn().mockResolvedValue(timeline("version-2")),
      cancelApply: vi.fn().mockResolvedValue(true),
      adjustBoundary: vi.fn().mockResolvedValue(timeline("version-3")),
      deleteClip: vi.fn().mockResolvedValue(timeline("version-4")),
      undo: vi.fn().mockResolvedValue(timeline("version-2")),
      redo: vi.fn().mockResolvedValue(timeline("version-3"))
    }
  } as unknown as VibCutApi;
});

describe("timelineEditorStore", () => {
  it("loads, applies and versions supported edits", async () => {
    const store = useTimelineEditorStore.getState();
    await store.load("project-1", "asset-1");
    expect(useTimelineEditorStore.getState()).toEqual(expect.objectContaining({
      status: "ready",
      timeline: expect.objectContaining({ currentVersionId: "version-1" })
    }));

    expect(await store.apply("project-1", "asset-1", ["suggestion-1"])).toBe(true);
    expect(window.vibcut?.timeline?.apply).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "asset-1",
      selectedSuggestionIds: ["suggestion-1"]
    });

    await store.adjustBoundary("clip-1", "start", 100);
    expect(window.vibcut?.timeline?.adjustBoundary).toHaveBeenCalledWith({
      projectId: "project-1",
      timelineId: "timeline-1",
      clipId: "clip-1",
      edge: "start",
      deltaMs: 100
    });
    await store.undo();
    await store.redo();
    expect(window.vibcut?.timeline?.undo).toHaveBeenCalled();
    expect(window.vibcut?.timeline?.redo).toHaveBeenCalled();
  });

  it("keeps the current timeline when a mutation fails", async () => {
    await useTimelineEditorStore.getState().load("project-1", "asset-1");
    vi.mocked(window.vibcut!.timeline!.deleteClip).mockRejectedValue(new Error("删除失败"));

    await useTimelineEditorStore.getState().deleteClip("clip-1");

    expect(useTimelineEditorStore.getState()).toEqual(expect.objectContaining({
      status: "error",
      errorMessage: "删除失败",
      timeline: expect.objectContaining({ currentVersionId: "version-1" })
    }));
  });

  it("blocks overlapping edits and reports cancellation failures", async () => {
    useTimelineEditorStore.setState({
      projectId: "project-1",
      mediaAssetId: "asset-1",
      timeline: timeline("version-1"),
      status: "saving"
    });
    expect(await useTimelineEditorStore.getState().apply(
      "project-1", "asset-1", ["suggestion-1"]
    )).toBe(false);
    expect(window.vibcut?.timeline?.apply).not.toHaveBeenCalled();

    vi.mocked(window.vibcut!.timeline!.cancelApply).mockRejectedValue(new Error("取消失败"));
    await useTimelineEditorStore.getState().cancelApply();
    expect(useTimelineEditorStore.getState()).toEqual(expect.objectContaining({
      status: "error",
      errorMessage: "取消失败"
    }));
  });
});

function timeline(currentVersionId: string): TimelineSummary {
  return {
    id: "timeline-1",
    projectId: "project-1",
    mediaAssetId: "asset-1",
    sourceDurationMs: 6_000,
    outputDurationMs: 4_000,
    currentVersionId,
    clips: [{
      id: "clip-1",
      timelineId: "timeline-1",
      sourceAssetId: "asset-1",
      sourceStartMs: 0,
      sourceEndMs: 4_000,
      outputStartMs: 0,
      outputEndMs: 4_000,
      position: 0
    }],
    subtitles: [],
    canUndo: true,
    canRedo: true,
    updatedAt: 1
  };
}
