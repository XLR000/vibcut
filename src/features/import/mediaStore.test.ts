import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VibCutApi } from "../../shared/ipc/types";
import { useProjectStore } from "../projects/projectStore";
import { useTranscriptStore } from "../transcript/transcriptStore";
import { useMediaStore } from "./mediaStore";

const project = {
  id: "project-1",
  name: "自动转写",
  projectPath: "/tmp/project-1",
  settings: { targetAspectRatio: "16:9" as const, cloudAiEnabled: false },
  createdAt: 1,
  updatedAt: 1
};

const video = {
  id: "video-1",
  projectId: project.id,
  sourcePath: "/tmp/source.mp4",
  workingCopyPath: "/tmp/project-1/media/video-1.mp4",
  fileName: "source.mp4",
  fileType: "video" as const,
  mimeType: "video/mp4",
  sizeBytes: 1,
  durationMs: 5_000,
  width: 640,
  height: 360,
  createdAt: 1
};

const subtitle = {
  id: "subtitle-1",
  projectId: project.id,
  sourcePath: "/tmp/captions.srt",
  workingCopyPath: "/tmp/project-1/media/subtitle-1.srt",
  fileName: "captions.srt",
  fileType: "subtitle" as const,
  mimeType: "text/srt",
  sizeBytes: 1,
  durationMs: null,
  width: null,
  height: null,
  createdAt: 1
};

const secondVideo = {
  ...video,
  id: "video-2",
  sourcePath: "/tmp/second.mp4",
  workingCopyPath: "/tmp/project-1/media/video-2.mp4",
  fileName: "second.mp4"
};

const sourceSubtitle = {
  ...subtitle,
  id: "subtitle-source",
  sourcePath: "/tmp/source.srt",
  workingCopyPath: "/tmp/project-1/media/subtitle-source.srt",
  fileName: "source.srt"
};

const secondSubtitle = {
  ...subtitle,
  id: "subtitle-second",
  sourcePath: "/tmp/second.srt",
  workingCopyPath: "/tmp/project-1/media/subtitle-second.srt",
  fileName: "second.srt"
};

beforeEach(() => {
  useProjectStore.setState({ currentProject: project });
  useMediaStore.setState({ assets: [], status: "idle", errorMessage: null });
  useTranscriptStore.setState({
    transcript: null,
    tasks: [],
    projectId: null,
    mediaAssetId: null,
    status: "idle",
    errorMessage: null
  });
  window.vibcut = {
    media: {
      importFiles: vi.fn().mockResolvedValue([video])
    },
    transcripts: {
      cancel: vi.fn(),
      createFromSubtitle: vi.fn().mockResolvedValue(null),
      get: vi.fn().mockResolvedValue(null),
      start: vi.fn().mockResolvedValue({
        id: "task-1",
        projectId: project.id,
        mediaAssetId: video.id,
        providerId: "local-whisper",
        status: "queued",
        progress: 0,
        message: "等待转写",
        errorMessage: null,
        transcriptId: null,
        createdAt: 1,
        updatedAt: 1
      })
    }
  } as unknown as VibCutApi;
});

describe("mediaStore automatic transcription", () => {
  it("starts local transcription immediately after a video import", async () => {
    await useMediaStore.getState().importFilePaths(["/tmp/source.mp4"]);

    expect(window.vibcut?.transcripts.start).toHaveBeenCalledWith({
      projectId: project.id,
      mediaAssetId: video.id,
      providerId: "local-whisper",
      cloudConsent: false
    });
    expect(useTranscriptStore.getState().projectId).toBe(project.id);
  });

  it("prefers an imported subtitle over automatic transcription", async () => {
    window.vibcut!.media.importFiles = vi.fn().mockResolvedValue([video, subtitle]);

    await useMediaStore
      .getState()
      .importFilePaths(["/tmp/source.mp4", "/tmp/captions.srt"]);

    expect(window.vibcut?.transcripts.createFromSubtitle).toHaveBeenCalledWith({
      projectId: project.id,
      subtitleAssetId: subtitle.id,
      mediaAssetId: video.id
    });
    expect(window.vibcut?.transcripts.start).not.toHaveBeenCalled();
  });

  it("uses an existing subtitle when the video is imported later", async () => {
    window.vibcut!.media.importFiles = vi
      .fn()
      .mockResolvedValueOnce([subtitle])
      .mockResolvedValueOnce([video]);

    await useMediaStore.getState().importFilePaths(["/tmp/captions.srt"]);
    await useMediaStore.getState().importFilePaths(["/tmp/source.mp4"]);

    expect(window.vibcut?.transcripts.createFromSubtitle).toHaveBeenCalledWith({
      projectId: project.id,
      subtitleAssetId: subtitle.id,
      mediaAssetId: video.id
    });
    expect(window.vibcut?.transcripts.start).not.toHaveBeenCalled();
  });

  it("delegates active-task cancellation to the atomic subtitle IPC", async () => {
    useMediaStore.setState({ assets: [video] });
    useTranscriptStore.setState({
      projectId: project.id,
      mediaAssetId: video.id,
      tasks: [
        {
          id: "task-running",
          projectId: project.id,
          mediaAssetId: video.id,
          providerId: "local-whisper",
          status: "running",
          progress: 35,
          message: "本地转写",
          errorMessage: null,
          transcriptId: null,
          createdAt: 1,
          updatedAt: 1
        }
      ]
    });
    window.vibcut!.media.importFiles = vi.fn().mockResolvedValue([subtitle]);
    window.vibcut!.transcripts.cancel = vi.fn().mockResolvedValue({
      ...useTranscriptStore.getState().tasks[0],
      status: "cancelled"
    });

    await useMediaStore.getState().importFilePaths(["/tmp/captions.srt"]);
    await vi.waitFor(() =>
      expect(window.vibcut?.transcripts.createFromSubtitle).toHaveBeenCalled()
    );

    expect(window.vibcut?.transcripts.cancel).not.toHaveBeenCalled();
    expect(window.vibcut?.transcripts.createFromSubtitle).toHaveBeenCalledWith({
      projectId: project.id,
      subtitleAssetId: subtitle.id,
      mediaAssetId: video.id
    });
  });

  it("matches multiple subtitles to videos by file name without overwriting", async () => {
    window.vibcut!.media.importFiles = vi
      .fn()
      .mockResolvedValue([video, secondSubtitle, secondVideo, sourceSubtitle]);

    await useMediaStore
      .getState()
      .importFilePaths([
        "/tmp/source.mp4",
        "/tmp/second.srt",
        "/tmp/second.mp4",
        "/tmp/source.srt"
      ]);

    expect(window.vibcut?.transcripts.createFromSubtitle).toHaveBeenCalledTimes(2);
    expect(window.vibcut?.transcripts.createFromSubtitle).toHaveBeenCalledWith({
      projectId: project.id,
      subtitleAssetId: sourceSubtitle.id,
      mediaAssetId: video.id
    });
    expect(window.vibcut?.transcripts.createFromSubtitle).toHaveBeenCalledWith({
      projectId: project.id,
      subtitleAssetId: secondSubtitle.id,
      mediaAssetId: secondVideo.id
    });
    expect(window.vibcut?.transcripts.start).not.toHaveBeenCalled();
  });

  it("does not auto-bind one subtitle when multiple videos share its file name", async () => {
    const duplicateVideo = {
      ...secondVideo,
      sourcePath: "/tmp/duplicate/source.mp4",
      fileName: "source.mp4"
    };
    window.vibcut!.media.importFiles = vi
      .fn()
      .mockResolvedValue([video, duplicateVideo, sourceSubtitle]);

    await useMediaStore
      .getState()
      .importFilePaths([
        "/tmp/source.mp4",
        "/tmp/duplicate/source.mp4",
        "/tmp/source.srt"
      ]);

    expect(window.vibcut?.transcripts.createFromSubtitle).not.toHaveBeenCalled();
    expect(window.vibcut?.transcripts.start).toHaveBeenCalledTimes(2);
    expect(window.vibcut?.transcripts.start).toHaveBeenCalledWith(
      expect.objectContaining({ mediaAssetId: video.id })
    );
    expect(window.vibcut?.transcripts.start).toHaveBeenCalledWith(
      expect.objectContaining({ mediaAssetId: duplicateVideo.id })
    );
  });
});
