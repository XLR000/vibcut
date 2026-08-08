import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCropSettingsStore } from "../aspect/cropSettingsStore";
import { useMediaStore } from "../import/mediaStore";
import { useMediaTaskStore } from "../media-tasks/mediaTaskStore";
import { useProjectStore } from "../projects/projectStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { useSubtitleTrackStore } from "../subtitles/subtitleTrackStore";
import { ExportPanel } from "./ExportPanel";
import { useExportStore } from "./exportStore";

beforeEach(() => {
  useProjectStore.setState({ currentProject: {
    id: "project-1", name: "口播", projectPath: "/tmp/project-1",
    settings: { targetAspectRatio: "16:9", cloudAiEnabled: true }, createdAt: 1, updatedAt: 1
  }});
  useMediaStore.setState({ assets: [{
    id: "asset-1", projectId: "project-1", sourcePath: "/tmp/source.mp4",
    workingCopyPath: "/tmp/working.mp4", fileName: "source.mp4", fileType: "video",
    mimeType: "video/mp4", sizeBytes: 1, durationMs: 10_000, width: 1920, height: 1080, createdAt: 1
  }], status: "ready", errorMessage: null });
  useMediaTaskStore.setState({ tasks: [{
    id: "task-1", projectId: "project-1", assetId: "asset-1", type: "prepare-preview",
    status: "succeeded", progress: 100, message: "完成", errorMessage: null,
    previewUrl: "vibcut-media://preview/asset-1", createdAt: 1, updatedAt: 1
  }], projectId: "project-1", status: "ready", errorMessage: null });
  useTimelineEditorStore.setState({ projectId: "project-1", mediaAssetId: "asset-1", timeline: {
    id: "timeline-1", projectId: "project-1", mediaAssetId: "asset-1", sourceDurationMs: 10_000,
    outputDurationMs: 10_000, currentVersionId: "version-1", clips: [{
      id: "clip-1", timelineId: "timeline-1", sourceAssetId: "asset-1", sourceStartMs: 0,
      sourceEndMs: 10_000, outputStartMs: 0, outputEndMs: 10_000, position: 0
    }], subtitles: [], canUndo: false, canRedo: false, updatedAt: 1
  }, status: "ready" });
  useCropSettingsStore.setState({ settings: {
    id: "crop-1", projectId: "project-1", mediaAssetId: "asset-1", aspectRatio: "16:9",
    cropX: 0.5, cropY: 0.5, cropScale: 1, updatedAt: 1
  }, projectId: "project-1", mediaAssetId: "asset-1", status: "ready", errorMessage: null });
  useSubtitleTrackStore.setState({ track: {
    id: "track-1", projectId: "project-1", mediaAssetId: "asset-1", transcriptId: "transcript-1",
    enabled: true, style: "basic", cues: [], updatedAt: 1
  }, projectId: "project-1", mediaAssetId: "asset-1", status: "ready", errorMessage: null });
  useExportStore.setState({ projectId: "project-1", mediaAssetId: "asset-1", jobs: [], status: "ready", errorMessage: null });
  window.vibcut = {
    getAppStatus: vi.fn(), projects: {} as never, media: {} as never, mediaTasks: {} as never,
    transcripts: {} as never, providers: {} as never,
    exports: {
      selectPath: vi.fn().mockResolvedValue({ filePath: "/tmp/result.mp4", exists: false }),
      start: vi.fn().mockResolvedValue({}), list: vi.fn().mockResolvedValue([]), cancel: vi.fn(),
      retry: vi.fn(), openLocation: vi.fn(), onUpdated: vi.fn().mockReturnValue(() => undefined)
    }
  };
});

describe("ExportPanel", () => {
  it("selects platform, resolution, subtitle option and starts an export", async () => {
    render(<ExportPanel />);
    expect(screen.getByText("MP4")).toBeInTheDocument();
    expect(screen.getByText("H.264")).toBeInTheDocument();
    expect(screen.getByText("AAC")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("发布平台"), { target: { value: "vertical" } });
    fireEvent.click(screen.getByRole("button", { name: "4K" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "烧录字幕" }));
    fireEvent.click(screen.getByRole("button", { name: "选择导出位置" }));
    await waitFor(() => expect(screen.getByDisplayValue("/tmp/result.mp4")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "导出 MP4" }));

    await waitFor(() => expect(window.vibcut?.exports?.start).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "asset-1",
      resolution: "4k",
      aspectRatio: "9:16",
      includeSubtitles: false,
      outputPath: "/tmp/result.mp4",
      overwriteExisting: false
    }));
  });

  it("disables export when no preview is available", async () => {
    useMediaTaskStore.setState({ tasks: [] });
    render(<ExportPanel />);
    expect(screen.getByRole("button", { name: "导出 MP4" })).toBeDisabled();
    expect(screen.getByText("预览尚未就绪")).toBeInTheDocument();
    await waitFor(() => expect(useExportStore.getState().status).toBe("ready"));
  });

  it("uses the current subtitle track switch as its initial value", async () => {
    useSubtitleTrackStore.setState((state) => ({ track: state.track ? { ...state.track, enabled: false } : null }));
    render(<ExportPanel />);
    expect(screen.getByRole("checkbox", { name: "烧录字幕" })).not.toBeChecked();
    await waitFor(() => expect(useExportStore.getState().status).toBe("ready"));
  });
});
