import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VibCutApi } from "../../shared/ipc/types";
import type { TimelineSummary } from "../../shared/timeline/types";
import { useMediaStore } from "../import/mediaStore";
import { useProjectStore } from "../projects/projectStore";
import { LightTimeline } from "./LightTimeline";
import { useTimelineEditorStore } from "./timelineEditorStore";
import { useTimelineStore } from "./timelineStore";

beforeEach(() => {
  useProjectStore.setState({ currentProject: {
    id: "project-1",
    name: "项目",
    projectPath: "/tmp/project-1",
    settings: { targetAspectRatio: "16:9", cloudAiEnabled: true },
    createdAt: 1,
    updatedAt: 1
  } });
  useMediaStore.setState({ assets: [{
    id: "asset-1",
    projectId: "project-1",
    sourcePath: "/tmp/source.mp4",
    workingCopyPath: "/tmp/project-1/media/source.mp4",
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 1,
    durationMs: 6_000,
    width: 1920,
    height: 1080,
    createdAt: 1
  }], status: "ready", errorMessage: null });
  useTimelineStore.setState({
    currentTime: 0,
    duration: 6,
    isPlaying: false,
    playbackRequestId: 0,
    togglePlaybackRequestId: 0,
    playbackStartTime: null,
    playbackEndTime: null,
    zoom: 2
  });
  useTimelineEditorStore.getState().clear();
  window.vibcut = { timeline: {
    getState: vi.fn().mockResolvedValue(timeline()),
    apply: vi.fn(),
    cancelApply: vi.fn(),
    adjustBoundary: vi.fn().mockResolvedValue(timeline()),
    deleteClip: vi.fn().mockResolvedValue(timeline()),
    undo: vi.fn().mockResolvedValue(timeline()),
    redo: vi.fn().mockResolvedValue(timeline())
  } } as unknown as VibCutApi;
});

describe("LightTimeline", () => {
  it("renders synced tracks and supports cut seek, boundary edits and history", async () => {
    const { container } = render(<LightTimeline />);
    expect(await screen.findByText("2 个结果片段")).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "视频结果时间轴" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "字幕时间轴" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "定位剪切点 2.0 秒" }));
    expect(useTimelineStore.getState().currentTime).toBe(4);

    fireEvent.click(screen.getByRole("button", { name: "片段 1" }));
    fireEvent.click(screen.getByTitle("入点增加 0.1 秒"));
    await waitFor(() => expect(window.vibcut?.timeline?.adjustBoundary).toHaveBeenCalledWith({
      projectId: "project-1",
      timelineId: "timeline-1",
      clipId: "clip-1",
      edge: "start",
      deltaMs: 100
    }));
    fireEvent.click(screen.getByTitle("撤销"));
    await waitFor(() => expect(window.vibcut?.timeline?.undo).toHaveBeenCalled());

    const scrollers = container.querySelectorAll<HTMLElement>(".track-scroll");
    scrollers[0].scrollLeft = 120;
    fireEvent.scroll(scrollers[0]);
    await waitFor(() => expect(scrollers[1].scrollLeft).toBe(120));

    fireEvent.keyDown(window, { key: " " });
    expect(useTimelineStore.getState().togglePlaybackRequestId).toBe(1);
    fireEvent.click(screen.getByTitle("更多剪辑操作"));
    expect(screen.getByRole("status")).toHaveTextContent("不在 v1 范围");
  });
});

function timeline(): TimelineSummary {
  const base = {
    timelineId: "timeline-1",
    sourceAssetId: "asset-1"
  };
  return {
    id: "timeline-1",
    projectId: "project-1",
    mediaAssetId: "asset-1",
    sourceDurationMs: 6_000,
    outputDurationMs: 4_000,
    currentVersionId: "version-1",
    clips: [
      { ...base, id: "clip-1", sourceStartMs: 0, sourceEndMs: 2_000, outputStartMs: 0, outputEndMs: 2_000, position: 0 },
      { ...base, id: "clip-2", sourceStartMs: 4_000, sourceEndMs: 6_000, outputStartMs: 2_000, outputEndMs: 4_000, position: 1 }
    ],
    subtitles: [{
      id: "subtitle-1",
      transcriptSegmentId: "segment-1",
      text: "保留字幕",
      sourceStartMs: 4_100,
      sourceEndMs: 5_000,
      outputStartMs: 2_100,
      outputEndMs: 3_000
    }],
    canUndo: true,
    canRedo: true,
    updatedAt: 1
  };
}
