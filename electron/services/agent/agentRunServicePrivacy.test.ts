import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import { mediaAssets, providerConfigs, transcriptSegments, transcripts } from "../../db/schema";
import { ProjectService } from "../projectService";
import { ProviderConfigService } from "../providerConfigService";
import { SuggestionService } from "../suggestionService";
import { TranscriptService } from "../transcriptService";
import { AgentRuntime } from "./agentRuntime";
import { AgentRunService } from "./agentRunService";
import type { AgentProviderAdapter } from "./providerAdapterContract";

let tempDir: string;
let database: AppDatabase;
let projects: ProjectService;
let projectIndex = 0;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-agent-privacy-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  projectIndex = 0;
  projects = new ProjectService({
    appDataDir: tempDir,
    database,
    idFactory: () => `project-${++projectIndex}`
  });
  insertConnectedProvider();
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("AgentRunService project cloud privacy", () => {
  it("uses local rules and records the privacy gate when the project has cloud AI disabled", async () => {
    const project = seedProject(false);
    const adapterAnalyze = vi.fn().mockResolvedValue([]);
    const service = createService(adapterAnalyze);

    service.start({ projectId: project.id, mediaAssetId: "video-1", instruction: "去停顿" });

    await waitForStatus(service);
    const state = service.getState({ projectId: project.id, mediaAssetId: "video-1" });
    expect(adapterAnalyze).not.toHaveBeenCalled();
    expect(state.suggestions).toContainEqual(expect.objectContaining({ action: "remove_pause" }));
    expect(state.run?.steps.find((step) => step.key === "analysis")?.message)
      .toBe("使用本地规则（云 AI 已关闭）");
  });

  it("allows the connected adapter only when the persisted project setting is enabled", async () => {
    const project = seedProject(true);
    const adapterAnalyze = vi.fn().mockResolvedValue([]);
    const service = createService(adapterAnalyze);

    service.start({ projectId: project.id, mediaAssetId: "video-1", instruction: "语义分析" });

    await waitForStatus(service);
    expect(adapterAnalyze).toHaveBeenCalledTimes(1);
  });
});

function createService(adapterAnalyze: AgentProviderAdapter["analyze"]): AgentRunService {
  return new AgentRunService({
    database,
    projectService: projects,
    transcriptService: new TranscriptService(database),
    suggestionService: new SuggestionService(database),
    providerConfigService: new ProviderConfigService({ database }),
    runtime: new AgentRuntime([{ providerType: "Codex", analyze: adapterAnalyze }])
  });
}

function seedProject(cloudAiEnabled: boolean) {
  const project = projects.createProject({ settings: { cloudAiEnabled } });
  database.db.insert(mediaAssets).values({
    id: "video-1",
    projectId: project.id,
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
  database.db.insert(transcripts).values({
    id: "transcript-1",
    projectId: project.id,
    mediaAssetId: "video-1",
    sourceAssetId: null,
    language: "zh",
    confidence: null,
    createdAt: 1,
    updatedAt: 1
  }).run();
  database.db.insert(transcriptSegments).values([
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
  return project;
}

function insertConnectedProvider(): void {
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
}

async function waitForStatus(service: AgentRunService): Promise<void> {
  await vi.waitFor(() => expect(service.getState({
    projectId: `project-${projectIndex}`,
    mediaAssetId: "video-1"
  }).run?.status).toBe("succeeded"));
}
