import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentStateSnapshot } from "../../shared/agent/types";
import type { VibCutApi } from "../../shared/ipc/types";
import { subscribeToAgentState, useAgentStore } from "./agentStore";

let emitUpdate: (snapshot: AgentStateSnapshot) => void;

beforeEach(() => {
  useAgentStore.setState({
    projectId: null,
    mediaAssetId: null,
    run: null,
    suggestions: [],
    status: "idle",
    errorMessage: null
  });
  window.vibcut = {
    agent: {
      getState: vi.fn().mockResolvedValue(snapshot("queued")),
      start: vi.fn().mockResolvedValue(snapshot("queued")),
      cancel: vi.fn().mockResolvedValue(snapshot("cancelled")),
      updateSuggestion: vi.fn().mockImplementation(async (input) => ({
        ...snapshot("succeeded").suggestions[0],
        ...input
      })),
      deleteSuggestion: vi.fn().mockResolvedValue(undefined),
      acceptLowRisk: vi.fn().mockResolvedValue([
        { ...snapshot("succeeded").suggestions[0], status: "accepted" }
      ]),
      onUpdated: vi.fn().mockImplementation((callback) => {
        emitUpdate = callback;
        return () => undefined;
      })
    }
  } as unknown as VibCutApi;
});

describe("agentStore", () => {
  it("loads state and applies matching task updates", async () => {
    await useAgentStore.getState().load("project-1", "video-1");
    const unsubscribe = subscribeToAgentState();

    emitUpdate(snapshot("succeeded"));

    expect(useAgentStore.getState()).toEqual(expect.objectContaining({
      status: "ready",
      suggestions: [expect.objectContaining({ id: "suggestion-1" })]
    }));
    emitUpdate({ ...snapshot("failed"), projectId: "other-project" });
    expect(useAgentStore.getState().status).toBe("ready");
    unsubscribe();
  });

  it("persists suggestion updates, low-risk acceptance and deletion", async () => {
    vi.mocked(window.vibcut!.agent!.getState).mockResolvedValue(snapshot("succeeded"));
    await useAgentStore.getState().load("project-1", "video-1");
    await useAgentStore.getState().updateSuggestion({
      projectId: "project-1",
      suggestionId: "suggestion-1",
      status: "rejected"
    });
    expect(useAgentStore.getState().suggestions[0].status).toBe("rejected");

    await useAgentStore.getState().acceptLowRisk("project-1", "video-1");
    expect(useAgentStore.getState().suggestions[0].status).toBe("accepted");

    await useAgentStore.getState().deleteSuggestion("project-1", "suggestion-1");
    expect(useAgentStore.getState().suggestions).toHaveLength(0);
  });

  it("does not let a late queued response overwrite a completed event", async () => {
    let resolveStart: (value: AgentStateSnapshot) => void = () => undefined;
    vi.mocked(window.vibcut!.agent!.start).mockReturnValue(
      new Promise<AgentStateSnapshot>((resolve) => {
        resolveStart = resolve;
      })
    );
    const unsubscribe = subscribeToAgentState();
    const pending = useAgentStore.getState().start("project-1", "video-1", "去停顿");

    emitUpdate(snapshot("succeeded"));
    resolveStart(snapshot("queued"));
    await pending;

    expect(useAgentStore.getState()).toEqual(expect.objectContaining({
      status: "ready",
      run: expect.objectContaining({ status: "succeeded" })
    }));
    unsubscribe();
  });

  it("ignores a failed start after the user switches projects", async () => {
    let rejectStart: (reason: Error) => void = () => undefined;
    vi.mocked(window.vibcut!.agent!.start).mockReturnValue(
      new Promise<AgentStateSnapshot>((_resolve, reject) => {
        rejectStart = reject;
      })
    );
    const pending = useAgentStore.getState().start("project-1", "video-1", "去停顿");
    useAgentStore.getState().clear();
    rejectStart(new Error("旧项目服务失败"));
    await pending;

    expect(useAgentStore.getState()).toEqual(expect.objectContaining({
      projectId: null,
      status: "idle",
      errorMessage: null
    }));
  });
});

function snapshot(status: "queued" | "succeeded" | "failed" | "cancelled"): AgentStateSnapshot {
  const ended = status === "queued" ? null : 2;
  return {
    projectId: "project-1",
    mediaAssetId: "video-1",
    run: {
      id: "run-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcriptId: "transcript-1",
      instruction: "节奏紧一点",
      providerType: null,
      skillName: "内置口播粗剪",
      status,
      errorMessage: status === "failed" ? "服务不可用" : null,
      createdAt: 1,
      updatedAt: 2,
      completedAt: ended,
      steps: []
    },
    suggestions: status === "succeeded" ? [{
      id: "suggestion-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      analysisResultId: "analysis-1",
      startMs: 1_000,
      endMs: 2_000,
      originalText: "停顿 1.0 秒",
      action: "remove_pause",
      reason: "明显停顿",
      riskLevel: "low",
      selected: true,
      status: "pending",
      createdAt: 1,
      updatedAt: 1
    }] : []
  };
}
