import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import {
  agentRuns,
  agentRunSteps,
  mediaAssets,
  projects,
  providerConfigs,
  transcriptSegments,
  transcripts
} from "../../db/schema";
import { ProviderConfigService } from "../providerConfigService";
import { SuggestionService } from "../suggestionService";
import { TranscriptService } from "../transcriptService";
import { AgentRuntime } from "./agentRuntime";
import { AgentRunService } from "./agentRunService";
import { createPlaceholderProviderAdapters } from "./providerAdapters";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-agent-run-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seedTranscript(database);
});

afterEach(() => {
  database?.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("AgentRunService", () => {
  it("persists execution steps and generated suggestions", async () => {
    const service = createService(new AgentRuntime(createPlaceholderProviderAdapters()));
    const initial = service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "节奏紧一点"
    });

    expect(initial.run?.status).toBe("queued");
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));

    const state = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(state.run?.steps).toHaveLength(4);
    expect(state.run?.steps.every((step) => step.status === "succeeded")).toBe(true);
    expect(state.suggestions).toContainEqual(expect.objectContaining({
      action: "remove_pause",
      riskLevel: "low",
      selected: true
    }));
  });

  it("reuses the default run for the same transcript", async () => {
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const service = createService({ analyze });

    const first = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });
    const second = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(second.run?.id).toBe(first.run?.id);
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));
    const third = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(third.run?.id).toBe(first.run?.id);
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("does not automatically restart a cancelled default run", async () => {
    const analyze = vi.fn(({ signal }: { signal?: AbortSignal }) =>
      new Promise<never>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
      })
    );
    const service = createService({ analyze });
    const initial = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    service.cancel(initial.run!.id);

    const ensured = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(ensured.run?.id).toBe(initial.run?.id);
    expect(ensured.run?.status).toBe("cancelled");
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("keeps previous suggestions when a connected provider fails", async () => {
    const service = createService(new AgentRuntime(createPlaceholderProviderAdapters()));
    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "去停顿" });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));
    const previousSuggestions = service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).suggestions;
    database.db.insert(providerConfigs).values({
      id: "provider-1",
      providerType: "Codex",
      displayName: "Codex",
      authStatus: "connected",
      modelId: null,
      reasoningLevel: null,
      isDefault: 1,
      createdAt: 1,
      updatedAt: 1
    }).run();

    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "再分析" });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("failed"));

    const failed = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(failed.run?.errorMessage).toContain("Codex Agent 尚未连接");
    expect(failed.suggestions).toEqual(previousSuggestions);
    expect(service.ensureDefault({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.id).toBe(failed.run?.id);
  });

  it("cancels an active run without replacing suggestions", async () => {
    const analyze = vi.fn(({ signal }: { signal?: AbortSignal }) =>
      new Promise<never>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
      })
    );
    const service = createService({ analyze });
    const initial = service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "分析"
    });
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());

    const cancelled = service.cancel(initial.run!.id);

    expect(cancelled.run?.status).toBe("cancelled");
    expect(cancelled.run?.errorMessage).toBe("Agent 分析已取消");
  });

  it("does not restart a queued run cancelled by a newer request", async () => {
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const service = createService({ analyze });
    const first = service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "第一次分析"
    });
    const second = service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "第二次分析"
    });

    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));

    const runs = database.db.select().from(agentRuns).all();
    expect(runs.find((run) => run.id === first.run?.id)?.status).toBe("cancelled");
    expect(runs.find((run) => run.id === second.run?.id)?.status).toBe("succeeded");
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("marks an interrupted persisted run as failed on restart", () => {
    database.db.insert(agentRuns).values({
      id: "run-interrupted",
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcriptId: "transcript-1",
      instruction: "分析",
      providerType: null,
      skillName: "内置口播粗剪",
      status: "running",
      errorMessage: null,
      createdAt: 1,
      updatedAt: 1,
      completedAt: null
    }).run();
    database.db.insert(agentRunSteps).values({
      id: "step-1",
      runId: "run-interrupted",
      key: "analysis",
      label: "分析字幕",
      status: "running",
      message: "处理中",
      position: 0,
      startedAt: 1,
      endedAt: null,
      createdAt: 1,
      updatedAt: 1
    }).run();

    const service = createService(new AgentRuntime([]));
    const state = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(state.run).toEqual(expect.objectContaining({
      status: "failed",
      errorMessage: "应用已重启，Agent 分析已中断，请重试"
    }));
    expect(state.run?.steps[0].status).toBe("failed");
  });

  it("resumes an interrupted persisted run once through ensureDefault", async () => {
    database.db.insert(agentRuns).values({
      id: "run-interrupted",
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcriptId: "transcript-1",
      instruction: "分析",
      providerType: null,
      skillName: "内置口播粗剪",
      status: "running",
      errorMessage: null,
      createdAt: 1,
      updatedAt: 1,
      completedAt: null
    }).run();
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const service = createService({ analyze });

    const resumed = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(resumed.run?.id).not.toBe("run-interrupted");
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));
    const ensured = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(ensured.run?.id).toBe(resumed.run?.id);
    expect(analyze).toHaveBeenCalledTimes(1);
  });
});

function createService(runtime: Pick<AgentRuntime, "analyze">): AgentRunService {
  let index = 0;
  return new AgentRunService({
    database,
    transcriptService: new TranscriptService(database),
    suggestionService: new SuggestionService(database),
    providerConfigService: new ProviderConfigService({ database }),
    runtime,
    idFactory: () => `agent-${++index}`
  });
}

function seedTranscript(target: AppDatabase): void {
  target.db.insert(projects).values({
    id: "project-1",
    name: "Agent 测试",
    projectPath: tempDir,
    settingsJson: "{}",
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null
  }).run();
  target.db.insert(mediaAssets).values({
    id: "video-1",
    projectId: "project-1",
    sourcePath: "/tmp/source.mp4",
    workingCopyPath: "/tmp/video.mp4",
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 1,
    durationMs: 3_000,
    resolutionJson: null,
    createdAt: 1
  }).run();
  target.db.insert(transcripts).values({
    id: "transcript-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    sourceAssetId: null,
    language: "zh",
    confidence: null,
    createdAt: 1,
    updatedAt: 1
  }).run();
  target.db.insert(transcriptSegments).values([
    {
      id: "segment-1",
      transcriptId: "transcript-1",
      startMs: 0,
      endMs: 1_000,
      text: "第一句",
      confidence: null,
      position: 0
    },
    {
      id: "segment-2",
      transcriptId: "transcript-1",
      startMs: 2_000,
      endMs: 3_000,
      text: "第二句",
      confidence: null,
      position: 1
    }
  ]).run();
}
