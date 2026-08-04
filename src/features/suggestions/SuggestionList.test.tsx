import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClipSuggestionSummary } from "../../shared/agent/types";
import type { VibCutApi } from "../../shared/ipc/types";
import { useAgentStore } from "../agent/agentStore";
import { useTimelineStore } from "../timeline/timelineStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { SuggestionList } from "./SuggestionList";

const lowRisk = suggestion("low-1", "low", true, "停顿 1.0 秒");
const highRisk = suggestion("high-1", "high", false, "今年增长 30% 的结论");

beforeEach(() => {
  useAgentStore.setState({
    projectId: "project-1",
    mediaAssetId: "video-1",
    run: null,
    suggestions: [lowRisk, highRisk],
    status: "ready",
    errorMessage: null
  });
  useTimelineStore.setState({
    currentTime: 0,
    duration: 10,
    isPlaying: false,
    playbackRequestId: 0,
    togglePlaybackRequestId: 0,
    playbackStartTime: null,
    playbackEndTime: null,
    zoom: 1
  });
  useTimelineEditorStore.setState({
    projectId: "project-1",
    mediaAssetId: "video-1",
    timeline: null,
    selectedClipId: null,
    snappingEnabled: true,
    status: "ready",
    errorMessage: null,
    scopeMessage: null
  });
  window.vibcut = {
    agent: {
      getState: vi.fn(),
      start: vi.fn(),
      cancel: vi.fn(),
      updateSuggestion: vi.fn().mockImplementation(async (input) => ({
        ...(input.suggestionId === lowRisk.id ? lowRisk : highRisk),
        ...input,
        selected: input.status === "accepted" ? true : input.status === "rejected" ? false : input.selected
      })),
      deleteSuggestion: vi.fn().mockResolvedValue(undefined),
      acceptLowRisk: vi.fn().mockResolvedValue([{ ...lowRisk, status: "accepted" }, highRisk]),
      onUpdated: vi.fn().mockReturnValue(() => undefined)
    },
    timeline: {
      getState: vi.fn(),
      apply: vi.fn().mockResolvedValue(timeline()),
      cancelApply: vi.fn().mockResolvedValue(true),
      adjustBoundary: vi.fn(),
      deleteClip: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn()
    }
  } as unknown as VibCutApi;
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => vi.restoreAllMocks());

describe("SuggestionList", () => {
  it("shows risk labels and plays the selected fragment", () => {
    render(<SuggestionList />);

    expect(screen.getAllByText("低风险")).toHaveLength(2);
    expect(screen.getAllByText("高风险")).toHaveLength(2);
    expect(screen.getByLabelText(`选择建议：${lowRisk.originalText}`)).toBeChecked();
    expect(screen.getByLabelText(`选择建议：${highRisk.originalText}`)).not.toBeChecked();

    fireEvent.click(screen.getAllByRole("button", { name: "播放片段" })[0]);
    expect(useTimelineStore.getState()).toEqual(expect.objectContaining({
      currentTime: 1,
      playbackRequestId: 1,
      playbackStartTime: 1,
      playbackEndTime: 2
    }));
  });

  it("accepts, rejects, edits and deletes a suggestion", async () => {
    render(<SuggestionList />);

    fireEvent.click(screen.getAllByRole("button", { name: "接受建议" })[0]);
    await waitFor(() => expect(window.vibcut?.agent?.updateSuggestion).toHaveBeenCalledWith({
      projectId: "project-1",
      suggestionId: "low-1",
      status: "accepted"
    }));

    fireEvent.change(screen.getByLabelText(`建议动作：${highRisk.originalText}`), {
      target: { value: "remove_phrase" }
    });
    fireEvent.click(screen.getAllByRole("button", { name: "拒绝建议" })[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "删除建议" })[0]);

    await waitFor(() => expect(window.vibcut?.agent?.deleteSuggestion).toHaveBeenCalledWith({
      projectId: "project-1",
      suggestionId: "low-1"
    }));
  });

  it("accepts all low-risk suggestions and filters by risk", async () => {
    render(<SuggestionList />);

    fireEvent.click(screen.getByRole("button", { name: "全部接受低风险" }));
    await waitFor(() => expect(window.vibcut?.agent?.acceptLowRisk).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }));

    fireEvent.click(screen.getByRole("button", { name: "高风险" }));
    expect(screen.queryByText(lowRisk.originalText)).not.toBeInTheDocument();
    expect(screen.getByText(highRisk.originalText)).toBeInTheDocument();
  });

  it("counts only pending suggestions in the review heading", async () => {
    render(<SuggestionList />);

    expect(screen.getByRole("heading", { name: "2 条待复核" })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "接受建议" })[0]);
    await waitFor(() => expect(
      screen.getByRole("heading", { name: "1 条待复核" })
    ).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole("button", { name: "拒绝建议" })[1]);
    await waitFor(() => expect(
      screen.getByRole("heading", { name: "2 条建议已复核" })
    ).toBeInTheDocument());
  });

  it("applies only selected suggestions to the timeline", async () => {
    render(<SuggestionList />);

    fireEvent.click(screen.getByRole("button", { name: "应用到时间线" }));

    await waitFor(() => expect(window.vibcut?.timeline?.apply).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1",
      selectedSuggestionIds: ["low-1"]
    }));
  });

  it("asks for confirmation before applying an uncut timeline", async () => {
    useAgentStore.setState({ suggestions: [
      { ...lowRisk, selected: false },
      { ...highRisk, selected: false }
    ] });
    vi.mocked(window.confirm).mockReturnValue(false);
    render(<SuggestionList />);

    fireEvent.click(screen.getByRole("button", { name: "应用到时间线" }));
    expect(window.confirm).toHaveBeenCalled();
    expect(window.vibcut?.timeline?.apply).not.toHaveBeenCalled();

    vi.mocked(window.confirm).mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "应用到时间线" }));
    await waitFor(() => expect(window.vibcut?.timeline?.apply).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1",
      selectedSuggestionIds: []
    }));
  });
});

function timeline() {
  return {
    id: "timeline-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    sourceDurationMs: 10_000,
    outputDurationMs: 9_000,
    currentVersionId: "version-1",
    clips: [],
    subtitles: [],
    canUndo: false,
    canRedo: false,
    updatedAt: 1
  };
}

function suggestion(
  id: string,
  riskLevel: ClipSuggestionSummary["riskLevel"],
  selected: boolean,
  originalText: string
): ClipSuggestionSummary {
  return {
    id,
    projectId: "project-1",
    mediaAssetId: "video-1",
    analysisResultId: `analysis-${id}`,
    startMs: id === "low-1" ? 1_000 : 3_000,
    endMs: id === "low-1" ? 2_000 : 4_000,
    originalText,
    action: id === "low-1" ? "remove_pause" : "remove_phrase",
    reason: "测试原因",
    riskLevel,
    selected,
    status: "pending",
    createdAt: 1,
    updatedAt: 1
  };
}
