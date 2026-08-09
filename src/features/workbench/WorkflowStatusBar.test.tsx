import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAgentStore } from "../agent/agentStore";
import { useMediaStore } from "../import/mediaStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { useTranscriptStore } from "../transcript/transcriptStore";
import { WorkflowStatusBar } from "./WorkflowStatusBar";
import { createAsset } from "./workbenchTestFixtures";

beforeEach(() => {
  useMediaStore.setState({ assets: [], status: "idle", errorMessage: null });
  useTranscriptStore.setState({
    projectId: null,
    mediaAssetId: null,
    transcript: null,
    tasks: [],
    status: "idle",
    errorMessage: null
  });
  useAgentStore.setState({
    projectId: null,
    mediaAssetId: null,
    run: null,
    suggestions: [],
    status: "idle",
    errorMessage: null
  });
  useTimelineEditorStore.setState({
    projectId: null,
    mediaAssetId: null,
    timeline: null,
    selectedClipId: null,
    status: "idle",
    errorMessage: null
  });
});

describe("WorkflowStatusBar", () => {
  it("shows the next real stage and navigates to its panel", () => {
    const onNavigate = vi.fn();
    render(<WorkflowStatusBar onNavigate={onNavigate} />);

    expect(screen.getByRole("navigation", { name: "口播处理流程" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /素材.*待导入/ })).toHaveAttribute("aria-current", "step");
    fireEvent.click(screen.getByRole("button", { name: /字幕.*等待素材/ }));
    expect(onNavigate).toHaveBeenCalledWith("transcript");
  });

  it("shows review and timeline actions from persisted stores", () => {
    useMediaStore.setState({ assets: [createAsset("video-1", "project-1", "source.mp4")] });
    useTranscriptStore.setState({
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcript: {
        id: "transcript-1",
        projectId: "project-1",
        mediaAssetId: "video-1",
        sourceAssetId: null,
        language: "zh",
        confidence: null,
        createdAt: 1,
        updatedAt: 1,
        segments: []
      },
      status: "ready"
    });
    useAgentStore.setState({
      projectId: "project-1",
      mediaAssetId: "video-1",
      status: "ready",
      run: {
        id: "run-1",
        projectId: "project-1",
        mediaAssetId: "video-1",
        transcriptId: "transcript-1",
        instruction: "默认口播成片",
        providerType: null,
        skillName: "内置口播粗剪",
        status: "succeeded",
        errorMessage: null,
        createdAt: 1,
        updatedAt: 2,
        completedAt: 2,
        steps: []
      },
      suggestions: [{
        id: "suggestion-1",
        projectId: "project-1",
        mediaAssetId: "video-1",
        analysisResultId: null,
        startMs: 0,
        endMs: 500,
        originalText: "嗯",
        action: "remove_filler",
        reason: "语气词",
        riskLevel: "low",
        selected: true,
        status: "pending",
        createdAt: 1,
        updatedAt: 1
      }]
    });
    const onNavigate = vi.fn();
    render(<WorkflowStatusBar onNavigate={onNavigate} />);

    expect(screen.getByRole("button", { name: /建议.*1 条待复核/ })).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("button", { name: /时间线.*待应用/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /建议.*1 条待复核/ }));
    expect(onNavigate).toHaveBeenCalledWith("suggestions");
    fireEvent.click(screen.getByRole("button", { name: /时间线.*待应用/ }));
    expect(onNavigate).toHaveBeenCalledWith("timeline");
  });

  it("keeps transcript and timeline failures visible when stale outputs exist", () => {
    useTranscriptStore.setState({
      transcript: {
        id: "transcript-1",
        projectId: "project-1",
        mediaAssetId: "video-1",
        sourceAssetId: null,
        language: "zh",
        confidence: null,
        createdAt: 1,
        updatedAt: 1,
        segments: []
      },
      status: "error",
      errorMessage: "转写失败"
    });
    useTimelineEditorStore.setState({
      timeline: {
        id: "timeline-1",
        projectId: "project-1",
        mediaAssetId: "video-1",
        sourceDurationMs: 3_000,
        outputDurationMs: 3_000,
        currentVersionId: "version-1",
        clips: [],
        subtitles: [],
        canUndo: false,
        canRedo: false,
        updatedAt: 1
      },
      status: "error",
      errorMessage: "应用失败"
    });

    render(<WorkflowStatusBar onNavigate={vi.fn()} />);

    expect(screen.getByRole("button", { name: /字幕.*需处理/ })).toHaveClass("is-error");
    expect(screen.getByRole("button", { name: /时间线.*需处理/ })).toHaveClass("is-error");
  });

  it("keeps a cancelled analysis visible as a recoverable state", () => {
    useAgentStore.setState({
      status: "ready",
      run: {
        id: "run-1",
        projectId: "project-1",
        mediaAssetId: "video-1",
        transcriptId: "transcript-1",
        instruction: "默认口播成片",
        providerType: null,
        skillName: "内置口播粗剪",
        status: "cancelled",
        errorMessage: "Agent 分析已取消",
        createdAt: 1,
        updatedAt: 2,
        completedAt: 2,
        steps: []
      }
    });

    render(<WorkflowStatusBar onNavigate={vi.fn()} />);

    expect(screen.getByRole("button", { name: /建议.*已取消，可重跑/ })).toHaveClass("is-cancelled");
  });
});
