import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMediaStore } from "../import/mediaStore";
import { useCropSettingsStore } from "../aspect/cropSettingsStore";
import { useMediaTaskStore } from "../media-tasks/mediaTaskStore";
import { useProjectStore } from "../projects/projectStore";
import { LightTimeline } from "../timeline/LightTimeline";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { useTimelineStore } from "../timeline/timelineStore";
import { VideoPreviewStage } from "./VideoPreviewStage";
import { resultTimeline } from "./videoPreviewTestFixtures";
import { useSubtitleTrackStore } from "../subtitles/subtitleTrackStore";

beforeEach(() => {
  useProjectStore.setState({
    currentProject: {
      id: "project-preview",
      name: "预览项目",
      projectPath: "/tmp/project-preview",
      settings: { targetAspectRatio: "16:9", cloudAiEnabled: true },
      createdAt: 1,
      updatedAt: 1
    }
  });
  useMediaStore.setState({
    assets: [
      {
        id: "asset-preview",
        projectId: "project-preview",
        sourcePath: "/tmp/preview.mp4",
        workingCopyPath: "/tmp/project-preview/media/preview.mp4",
        fileName: "preview.mp4",
        fileType: "video",
        mimeType: "video/mp4",
        sizeBytes: 10,
        durationMs: 60_000,
        width: 1920,
        height: 1080,
        createdAt: 1
      }
    ],
    status: "ready",
    errorMessage: null
  });
  useMediaTaskStore.setState({
    tasks: [],
    projectId: "project-preview",
    status: "ready",
    errorMessage: null
  });
  useTimelineStore.setState({
    currentTime: 0,
    duration: 0,
    isPlaying: false,
    playbackRequestId: 0,
    togglePlaybackRequestId: 0,
    playbackStartTime: null,
    playbackEndTime: null,
    zoom: 1
  });
  useTimelineEditorStore.setState({
    projectId: null,
    mediaAssetId: null,
    timeline: null,
    selectedClipId: null,
    snappingEnabled: true,
    status: "idle",
    errorMessage: null,
    scopeMessage: null
  });
  useCropSettingsStore.setState({
    settings: null,
    projectId: null,
    mediaAssetId: null,
    status: "idle",
    errorMessage: null
  });
  useSubtitleTrackStore.setState({
    track: null,
    projectId: null,
    mediaAssetId: null,
    status: "idle",
    errorMessage: null
  });
  window.vibcut = {
    getAppStatus: vi.fn(),
    projects: {
      create: vi.fn(),
      open: vi.fn(),
      listRecent: vi.fn(),
      removeRecent: vi.fn(),
      delete: vi.fn(),
      updateSettings: vi.fn()
    },
    media: {
      selectImportFiles: vi.fn(),
      importFiles: vi.fn(),
      listProjectAssets: vi.fn(),
      removeAsset: vi.fn()
    },
    mediaTasks: {
      start: vi.fn().mockResolvedValue({
        id: "task-preview",
        projectId: "project-preview",
        assetId: "asset-preview",
        type: "prepare-preview",
        status: "running",
        progress: 12,
        message: "读取媒体信息",
        errorMessage: null,
        previewUrl: null,
        createdAt: 1,
        updatedAt: 1
      }),
      cancel: vi.fn(),
      list: vi.fn(),
      onUpdated: vi.fn().mockReturnValue(() => undefined)
    },
    transcripts: {
      get: vi.fn(),
      createFromSubtitle: vi.fn(),
      updateSegment: vi.fn(),
      start: vi.fn(),
      cancel: vi.fn(),
      listTasks: vi.fn(),
      onTaskUpdated: vi.fn().mockReturnValue(() => undefined)
    },
    providers: {
      list: vi.fn(),
      configure: vi.fn(),
      testConnection: vi.fn(),
      clearCredential: vi.fn(),
      refreshStatuses: vi.fn()
    }
  };
});

describe("VideoPreviewStage", () => {
  it("syncs a timeline seek to the video playhead", async () => {
    render(
      <>
        <VideoPreviewStage />
        <LightTimeline />
      </>
    );
    const region = screen.getByRole("region", { name: "视频预览" });
    const video = region.querySelector("video");
    expect(video).not.toBeNull();
    Object.defineProperty(video, "duration", { configurable: true, value: 60 });
    fireEvent.durationChange(video as HTMLVideoElement);

    const lane = screen.getByRole("slider", { name: "视频结果时间轴" });
    vi.spyOn(lane, "getBoundingClientRect").mockReturnValue({
      bottom: 10,
      height: 10,
      left: 0,
      right: 100,
      top: 0,
      width: 100,
      x: 0,
      y: 0,
      toJSON: () => ({})
    });
    fireEvent.click(lane, { clientX: 50 });

    await waitFor(() => expect(useTimelineStore.getState().currentTime).toBe(30));
    await waitFor(() => expect((video as HTMLVideoElement).currentTime).toBe(30));
  });

  it("plays from a fragment requested by a suggestion", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    render(<VideoPreviewStage />);
    const video = screen
      .getByRole("region", { name: "视频预览" })
      .querySelector("video") as HTMLVideoElement;
    act(() => {
      useTimelineStore.getState().setDuration(60);
      useTimelineStore.getState().requestPlayback(12.5, 13.5);
    });

    Object.defineProperty(video, "currentTime", { configurable: true, writable: true, value: 0 });
    fireEvent.timeUpdate(video);

    await waitFor(() => expect(video.currentTime).toBe(12.5));
    expect(useTimelineStore.getState().currentTime).toBe(12.5);
    expect(play).toHaveBeenCalled();

    Object.defineProperty(video, "currentTime", { configurable: true, writable: true, value: 13.5 });
    fireEvent.timeUpdate(video);

    expect(pause).toHaveBeenCalled();
    expect(useTimelineStore.getState()).toEqual(expect.objectContaining({
      currentTime: 13.5,
      playbackStartTime: null,
      playbackEndTime: null
    }));
  });

  it("jumps across removed ranges while previewing the result timeline", () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    useTimelineStore.setState({ duration: 60 });
    useTimelineEditorStore.setState({ timeline: resultTimeline() });
    render(<VideoPreviewStage />);
    const video = screen
      .getByRole("region", { name: "视频预览" })
      .querySelector("video") as HTMLVideoElement;

    Object.defineProperty(video, "currentTime", { configurable: true, writable: true, value: 2.3 });
    fireEvent.timeUpdate(video);
    expect(video.currentTime).toBe(4);
    expect(useTimelineStore.getState().currentTime).toBe(4);

    video.currentTime = 6;
    fireEvent.timeUpdate(video);
    expect(pause).toHaveBeenCalled();
    expect(useTimelineStore.getState().currentTime).toBe(6);
  });

  it("shows a retry action when fragment playback fails", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(
      new Error("unsupported media")
    );
    render(<VideoPreviewStage />);
    vi.mocked(window.vibcut!.mediaTasks.start).mockClear();

    act(() => {
      useTimelineStore.getState().setDuration(60);
      useTimelineStore.getState().requestPlayback(4, 5);
    });

    expect(await screen.findByText("片段播放失败，请重试预览")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试预览" }));
    await waitFor(() => expect(window.vibcut?.mediaTasks.start).toHaveBeenCalledWith({
      projectId: "project-preview",
      assetId: "asset-preview",
      force: true
    }));
  });

  it("shows a failed media task and lets the user retry it", async () => {
    useMediaTaskStore.setState({
      tasks: [
        {
          id: "failed-task",
          projectId: "project-preview",
          assetId: "asset-preview",
          type: "prepare-preview",
          status: "failed",
          progress: 55,
          message: "处理失败",
          errorMessage: "代理视频生成失败",
          previewUrl: null,
          createdAt: 1,
          updatedAt: 2
        }
      ],
      projectId: "project-preview",
      status: "ready",
      errorMessage: "代理视频生成失败"
    });

    render(<VideoPreviewStage />);
    expect(screen.getByText("代理视频生成失败")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "重试" }));

    await waitFor(() =>
      expect(window.vibcut?.mediaTasks.start).toHaveBeenCalledWith({
        projectId: "project-preview",
        assetId: "asset-preview",
        force: true
      })
    );
  });

  it("keeps the timeline playhead when switching to a generated preview", async () => {
    useTimelineStore.setState({ currentTime: 1.5, duration: 3 });
    const { rerender } = render(<VideoPreviewStage />);
    const originalVideo = screen
      .getByRole("region", { name: "视频预览" })
      .querySelector("video") as HTMLVideoElement;
    await waitFor(() => expect(originalVideo.currentTime).toBe(1.5));

    useMediaTaskStore.setState({
      tasks: [
        {
          id: "ready-task",
          projectId: "project-preview",
          assetId: "asset-preview",
          type: "prepare-preview",
          status: "succeeded",
          progress: 100,
          message: "预览已就绪",
          errorMessage: null,
          previewUrl: "vibcut-media://preview/asset-preview",
          createdAt: 1,
          updatedAt: 2
        }
      ]
    });
    rerender(<VideoPreviewStage />);

    const previewVideo = screen
      .getByRole("region", { name: "视频预览" })
      .querySelector("video") as HTMLVideoElement;
    await waitFor(() => expect(previewVideo.currentTime).toBe(1.5));
  });

  it("renders the persisted ratio, framing and safe title area", () => {
    useCropSettingsStore.setState({
      projectId: "project-preview",
      mediaAssetId: "asset-preview",
      status: "ready",
      settings: {
        id: "crop-1",
        projectId: "project-preview",
        mediaAssetId: "asset-preview",
        aspectRatio: "9:16",
        cropX: 0.25,
        cropY: 0.75,
        cropScale: 1.4,
        updatedAt: 1
      }
    });

    render(<VideoPreviewStage />);

    const region = screen.getByRole("region", { name: "视频预览" });
    const canvas = region.querySelector(".preview-canvas") as HTMLElement;
    const video = region.querySelector("video") as HTMLVideoElement;
    expect(canvas).toHaveStyle({ aspectRatio: "9 / 16" });
    expect(video).toHaveStyle({ objectPosition: "25% 75%", transform: "scale(1.4)" });
    expect(region.querySelector(".safe-title-area")).not.toBeNull();
  });
});
