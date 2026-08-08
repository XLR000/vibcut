import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VibCutApi } from "../../shared/ipc/types";
import type { SubtitleTrackSummary } from "../../shared/subtitles/types";
import { useAgentStore } from "../agent/agentStore";
import { useMediaStore } from "../import/mediaStore";
import { useProjectStore } from "../projects/projectStore";
import { useSubtitleTrackStore } from "../subtitles/subtitleTrackStore";
import { TranscriptPanel } from "./TranscriptPanel";
import { useTranscriptStore } from "./transcriptStore";

const transcript = {
  id: "transcript-1",
  projectId: "project-1",
  mediaAssetId: "video-1",
  sourceAssetId: "subtitle-1",
  language: null,
  confidence: null,
  createdAt: 1,
  updatedAt: 1,
  segments: [
    {
      id: "segment-1",
      transcriptId: "transcript-1",
      startMs: 0,
      endMs: 1_500,
      text: "原字幕",
      confidence: null,
      position: 0
    }
  ]
};

beforeEach(() => {
  useAgentStore.setState({
    projectId: "project-1",
    mediaAssetId: "video-1",
    run: null,
    suggestions: [],
    status: "ready",
    errorMessage: null
  });
  useProjectStore.setState({
    currentProject: {
      id: "project-1",
      name: "字幕项目",
      projectPath: "/tmp/project-1",
      settings: { targetAspectRatio: "16:9", cloudAiEnabled: true },
      createdAt: 1,
      updatedAt: 1
    }
  });
  useMediaStore.setState({
    assets: [
      {
        id: "video-1",
        projectId: "project-1",
        sourcePath: "/tmp/video.mp4",
        workingCopyPath: "/tmp/project-1/media/video.mp4",
        fileName: "video.mp4",
        fileType: "video",
        mimeType: "video/mp4",
        sizeBytes: 1,
        durationMs: 3_000,
        width: 640,
        height: 360,
        createdAt: 1
      },
      {
        id: "subtitle-1",
        projectId: "project-1",
        sourcePath: "/tmp/captions.srt",
        workingCopyPath: "/tmp/project-1/media/captions.srt",
        fileName: "captions.srt",
        fileType: "subtitle",
        mimeType: "text/srt",
        sizeBytes: 1,
        durationMs: null,
        width: null,
        height: null,
        createdAt: 1
      }
    ],
    status: "ready",
    errorMessage: null
  });
  useTranscriptStore.setState({
    transcript: null,
    tasks: [],
    projectId: "project-1",
    status: "ready",
    errorMessage: null
  });
  useSubtitleTrackStore.setState({
    track: null,
    projectId: null,
    mediaAssetId: null,
    status: "idle",
    errorMessage: null
  });
  const track = createTrack();
  window.vibcut = {
    transcripts: {
      get: vi.fn(),
      createFromSubtitle: vi.fn().mockResolvedValue(transcript),
      updateSegment: vi.fn().mockResolvedValue({ ...transcript.segments[0], text: "新字幕" }),
      start: vi.fn(),
      cancel: vi.fn(),
      listTasks: vi.fn(),
      onTaskUpdated: vi.fn().mockReturnValue(() => undefined)
    },
    subtitleTracks: {
      getState: vi.fn().mockResolvedValue(track),
      updateTrack: vi.fn().mockResolvedValue(track),
      updateCue: vi.fn().mockImplementation((input: { cueId: string; text?: string }) =>
        Promise.resolve({
          ...track,
          updatedAt: 2,
          cues: track.cues.map((cue) => cue.id === input.cueId && input.text
            ? { ...cue, text: input.text }
            : cue)
        })
      )
    }
  } as unknown as VibCutApi;
});

describe("TranscriptPanel", () => {
  it("creates a transcript from an imported subtitle and saves segment edits", async () => {
    render(<TranscriptPanel />);
    fireEvent.click(screen.getByRole("button", { name: "从字幕文件生成" }));

    await waitFor(() => expect(screen.getByLabelText("字幕 1")).toHaveValue("原字幕"));
    expect(window.vibcut?.transcripts.createFromSubtitle).toHaveBeenCalledWith({
      projectId: "project-1",
      subtitleAssetId: "subtitle-1",
      mediaAssetId: "video-1"
    });

    fireEvent.change(screen.getByLabelText("字幕 1"), { target: { value: "新字幕" } });
    fireEvent.blur(screen.getByLabelText("字幕 1"));

    await waitFor(() =>
      expect(window.vibcut?.subtitleTracks?.updateCue).toHaveBeenCalledWith({
        projectId: "project-1",
        cueId: "cue-1",
        text: "新字幕"
      })
    );
  });

  it("starts local transcription for an imported video", async () => {
    render(<TranscriptPanel />);
    fireEvent.click(screen.getByRole("button", { name: "本地转写" }));

    await waitFor(() =>
      expect(window.vibcut?.transcripts.start).toHaveBeenCalledWith({
        projectId: "project-1",
        mediaAssetId: "video-1",
        providerId: "local-whisper",
        cloudConsent: false
      })
    );
  });

  it("does not offer an ambiguous subtitle to videos with the same file name", () => {
    const [videoAsset, subtitleAsset] = useMediaStore.getState().assets;
    useMediaStore.setState({
      assets: [
        { ...videoAsset, fileName: "source.mp4" },
        {
          ...videoAsset,
          id: "video-2",
          sourcePath: "/tmp/duplicate/source.mp4",
          fileName: "source.mp4"
        },
        { ...subtitleAsset, fileName: "source.srt" }
      ]
    });

    render(<TranscriptPanel />);

    expect(screen.getByRole("button", { name: "从字幕文件生成" })).toBeDisabled();
  });

  it("marks low-confidence transcript segments for review", () => {
    useTranscriptStore.setState({
      transcript: {
        ...transcript,
        segments: [{ ...transcript.segments[0], confidence: 0.42 }]
      }
    });
    useSubtitleTrackStore.setState({
      track: createTrack({ confidence: 0.42 }),
      projectId: "project-1",
      mediaAssetId: "video-1",
      status: "ready"
    });

    render(<TranscriptPanel />);

    expect(screen.getByText("低置信，请复核")).toBeInTheDocument();
    expect(screen.getByLabelText("字幕 1")).toHaveAttribute("maxlength", "80");
  });

  it("highlights transcript segments covered by clip suggestions", () => {
    useTranscriptStore.setState({ transcript });
    useSubtitleTrackStore.setState({
      track: createTrack(),
      projectId: "project-1",
      mediaAssetId: "video-1",
      status: "ready"
    });
    useAgentStore.setState({
      suggestions: [{
        id: "suggestion-1",
        projectId: "project-1",
        mediaAssetId: "video-1",
        analysisResultId: "analysis-1",
        startMs: 200,
        endMs: 500,
        originalText: "嗯",
        action: "remove_filler",
        reason: "孤立语气词",
        riskLevel: "low",
        selected: true,
        status: "pending",
        createdAt: 1,
        updatedAt: 1
      }]
    });

    render(<TranscriptPanel />);

    expect(screen.getByText("1 条剪辑建议")).toBeInTheDocument();
    expect(screen.getByLabelText("字幕 1").closest("li")).toHaveClass("has-suggestions");
  });

  it("shows an explicit retry action after transcription fails", () => {
    useTranscriptStore.setState({
      transcript: null,
      tasks: [
        {
          id: "task-failed",
          projectId: "project-1",
          mediaAssetId: "video-1",
          providerId: "local-whisper",
          status: "failed",
          progress: 35,
          message: "转写失败",
          errorMessage: "本地引擎异常",
          transcriptId: null,
          createdAt: 1,
          updatedAt: 2
        }
      ],
      status: "error",
      errorMessage: "本地引擎异常"
    });

    render(<TranscriptPanel />);

    expect(screen.getByRole("button", { name: "重试本地转写" })).toBeEnabled();
    expect(screen.getByText("本地引擎异常")).toBeInTheDocument();
  });
});

function createTrack(cueChanges: Partial<SubtitleTrackSummary["cues"][number]> = {}): SubtitleTrackSummary {
  return {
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
      text: "原字幕",
      originalText: "原字幕",
      startMs: 0,
      endMs: 1_500,
      confidence: null,
      hidden: false,
      ...cueChanges
    }]
  };
}
