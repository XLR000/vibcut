import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { useTimelineStore } from "../timeline/timelineStore";
import { useSubtitleTrackStore } from "./subtitleTrackStore";
import { SubtitleOverlay } from "./SubtitleOverlay";

beforeEach(() => {
  useTimelineStore.setState({ currentTime: 0.5 });
  useTimelineEditorStore.setState({ timeline: null });
  useSubtitleTrackStore.setState({
    projectId: "project-1",
    mediaAssetId: "video-1",
    status: "ready",
    errorMessage: null,
    track: {
      id: "track-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcriptId: "transcript-1",
      enabled: true,
      style: "basic",
      updatedAt: 1,
      cues: [{
        id: "cue-1",
        transcriptSegmentId: "segment-1",
        text: "保留在安全区域",
        originalText: "保留在安全区域",
        startMs: 0,
        endMs: 1_000,
        confidence: null,
        hidden: false
      }]
    }
  });
});

describe("SubtitleOverlay", () => {
  it("shows the active enabled subtitle cue", () => {
    render(<SubtitleOverlay />);
    expect(screen.getByText("保留在安全区域")).toBeInTheDocument();
  });

  it("does not show a cue removed from the result timeline", () => {
    useTimelineEditorStore.setState({
      timeline: {
        id: "timeline-1",
        projectId: "project-1",
        mediaAssetId: "video-1",
        sourceDurationMs: 3_000,
        outputDurationMs: 2_000,
        currentVersionId: "version-1",
        clips: [{
          id: "clip-1",
          timelineId: "timeline-1",
          sourceAssetId: "video-1",
          sourceStartMs: 1_000,
          sourceEndMs: 3_000,
          outputStartMs: 0,
          outputEndMs: 2_000,
          position: 0
        }],
        subtitles: [],
        canUndo: true,
        canRedo: false,
        updatedAt: 1
      }
    });

    render(<SubtitleOverlay />);
    expect(screen.queryByText("保留在安全区域")).not.toBeInTheDocument();
  });

  it("respects the track-level subtitle switch", () => {
    useSubtitleTrackStore.setState((state) => ({
      track: state.track ? { ...state.track, enabled: false } : null
    }));
    render(<SubtitleOverlay />);
    expect(screen.queryByText("保留在安全区域")).not.toBeInTheDocument();
  });
});
