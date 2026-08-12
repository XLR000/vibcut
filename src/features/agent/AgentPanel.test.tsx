import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentStateSnapshot } from "../../shared/agent/types";
import type { VibCutApi } from "../../shared/ipc/types";
import { useMediaStore } from "../import/mediaStore";
import { useProjectStore } from "../projects/projectStore";
import { useProviderStore } from "../providers/providerStore";
import { useTranscriptStore } from "../transcript/transcriptStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { AgentPanel } from "./AgentPanel";
import { useAgentStore } from "./agentStore";
import { useSkillStore } from "../skills/skillStore";

beforeEach(() => {
  useProjectStore.setState({ currentProject: {
    id: "project-1",
    name: "Agent 项目",
    projectPath: "/tmp/project-1",
    settings: { targetAspectRatio: "16:9", cloudAiEnabled: false },
    createdAt: 1,
    updatedAt: 1
  } });
  useMediaStore.setState({ assets: [{
    id: "video-1",
    projectId: "project-1",
    sourcePath: "/tmp/source.mp4",
    workingCopyPath: "/tmp/project-1/video.mp4",
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 1,
    durationMs: 3_000,
    width: 640,
    height: 360,
    createdAt: 1
  }], status: "ready", errorMessage: null });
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
    status: "ready",
    errorMessage: null
  });
  useProviderStore.setState({ providers: [], status: "ready", errorMessage: null });
  useAgentStore.setState({
    projectId: null,
    mediaAssetId: null,
    run: null,
    suggestions: [],
    permissionRequest: null,
    status: "idle",
    errorMessage: null
  });
  useSkillStore.setState({ skills: [], selected: null, status: "ready", errorMessage: null });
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
});

describe("AgentPanel", () => {
  it("accepts the 1000-character instruction limit from the product spec", () => {
    setAgentApi(vi.fn().mockResolvedValue(snapshot(null)), vi.fn());
    render(<AgentPanel />);

    expect(screen.getByLabelText("剪辑目标")).toHaveAttribute("maxlength", "1000");
  });

  it("discloses cloud data intent without a connected Provider", async () => {
    const getState = vi.fn().mockResolvedValue(snapshot(null));
    setAgentApi(getState, vi.fn());
    const project = useProjectStore.getState().currentProject;
    useProjectStore.setState({
      currentProject: project
        ? { ...project, settings: { ...project.settings, cloudAiEnabled: true } }
        : null
    });

    render(<AgentPanel />);
    await waitFor(() => expect(getState).toHaveBeenCalled());

    expect(screen.getByText(
      "将发送字幕文本、时间戳、剪辑目标和 Skill 规则；不会发送视频或音频"
    )).toBeInTheDocument();
    expect(screen.queryByText("使用本地口播规则，不发送视频或字幕。")).not.toBeInTheDocument();
  });

  it("leaves automatic workflow ownership to the main process", async () => {
    const getState = vi.fn().mockResolvedValue(snapshot(null));
    const start = vi.fn().mockResolvedValue(snapshot("queued"));
    setAgentApi(getState, start);
    useProviderStore.setState({
      providers: [{
        id: "provider-1",
        providerType: "ThirdPartyAPI",
        displayName: "第三方 API",
        authStatus: "connected",
        modelId: "mock-model",
        reasoningLevel: "medium",
        preset: "custom-responses",
        baseUrl: "https://api.example.com/v1",
        lastError: null,
        credentialConfigured: true,
        isDefault: true,
        createdAt: 1,
        updatedAt: 1
      }],
      status: "ready",
      errorMessage: null
    });

    render(<AgentPanel />);

    await waitFor(() => expect(getState).toHaveBeenCalled());
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "生成建议" }));
    await waitFor(() => expect(start).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "整理成节奏紧凑、能直接发布的口播视频"
    }));
    expect(screen.getByText("使用本地口播规则，不发送视频或字幕。")).toBeInTheDocument();

    act(() => {
      useProjectStore.setState((state) => ({
        currentProject: state.currentProject
          ? { ...state.currentProject, settings: { ...state.currentProject.settings, cloudAiEnabled: true } }
          : null
      }));
    });
    expect(screen.getByText(
      "将发送字幕文本、时间戳、剪辑目标和 Skill 规则；不会发送视频或音频"
    )).toBeInTheDocument();
  });

  it("shows a failed execution node and retries with the current instruction", async () => {
    const getState = vi.fn().mockResolvedValue(snapshot("failed"));
    const start = vi.fn().mockResolvedValue(snapshot("queued"));
    setAgentApi(getState, start);

    render(<AgentPanel />);

    await waitFor(() => expect(screen.getAllByText("服务不可用")).toHaveLength(2));
    fireEvent.change(screen.getByLabelText("剪辑目标"), { target: { value: "少删例子" } });
    fireEvent.click(screen.getByRole("button", { name: "重试分析" }));

    await waitFor(() => expect(start).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "少删例子"
    }));
  });

  it("scopes a manual instruction to the selected timeline clip", async () => {
    useTimelineEditorStore.setState({
      projectId: "project-1",
      mediaAssetId: "video-1",
      selectedClipId: "clip-1",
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
          sourceStartMs: 500,
          sourceEndMs: 2_500,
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
    const getState = vi.fn().mockResolvedValue(snapshot(null));
    const start = vi.fn().mockResolvedValue(snapshot(null));
    setAgentApi(getState, start);

    render(<AgentPanel />);
    await waitFor(() => expect(getState).toHaveBeenCalled());
    expect(start).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("剪辑目标"), { target: { value: "再紧一点" } });
    fireEvent.click(screen.getByRole("button", { name: "生成建议" }));

    await waitFor(() => expect(start).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "再紧一点\n只处理时间线片段 1（00:00.5–00:02.5）。"
    }));
    fireEvent.click(screen.getByTitle("移除上下文"));
    expect(screen.queryByLabelText("当前 Agent 上下文")).not.toBeInTheDocument();
  });

  it("sends an explicitly selected installed Skill", async () => {
    useSkillStore.setState({
      skills: [{
        id: "skill-1",
        name: "短视频重组",
        description: "重组表达",
        version: null,
        sourceType: "directory",
        enabled: true,
        hasScripts: false,
        permissions: [],
        fileAccesses: [],
        blockedActions: [],
        fileTree: ["SKILL.md"],
        createdAt: 1,
        updatedAt: 1
      }]
    });
    const getState = vi.fn().mockResolvedValue(snapshot(null));
    const start = vi.fn().mockResolvedValue(snapshot("queued"));
    setAgentApi(getState, start);
    render(<AgentPanel />);
    await waitFor(() => expect(getState).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("选择 Skill"), { target: { value: "skill-1" } });
    fireEvent.click(screen.getByRole("button", { name: "生成建议" }));

    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ skillId: "skill-1" })));
  });
});

function setAgentApi(getState: ReturnType<typeof vi.fn>, start: ReturnType<typeof vi.fn>): void {
  window.vibcut = {
    agent: {
      getState,
      start,
      cancel: vi.fn(),
      decidePermission: vi.fn(),
      updateSuggestion: vi.fn(),
      deleteSuggestion: vi.fn(),
      acceptLowRisk: vi.fn(),
      onUpdated: vi.fn().mockReturnValue(() => undefined)
    }
  } as unknown as VibCutApi;
}

function snapshot(status: "queued" | "failed" | null): AgentStateSnapshot {
  return {
    projectId: "project-1",
    mediaAssetId: "video-1",
    run: status ? {
      id: "run-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcriptId: "transcript-1",
      instruction: "默认目标",
      providerType: null,
      skillName: "内置口播粗剪",
      status,
      errorMessage: status === "failed" ? "服务不可用" : null,
      createdAt: 1,
      updatedAt: 1,
      completedAt: status === "failed" ? 1 : null,
      steps: [{
        id: "step-1",
        runId: "run-1",
        key: "analysis",
        label: "分析字幕",
        status,
        message: status === "failed" ? "服务不可用" : "等待执行",
        position: 0,
        startedAt: 1,
        endedAt: status === "failed" ? 2 : null
      }]
    } : null,
    suggestions: []
  };
}
