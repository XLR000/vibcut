import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import {
  mediaAssets,
  projects,
  providerConfigs,
  transcriptSegments,
  transcripts
} from "../../db/schema";
import type { ProviderCommandRunner } from "../providers/providerCommandRunner";
import { ProviderConfigService } from "../providerConfigService";
import { SuggestionService } from "../suggestionService";
import { TranscriptService } from "../transcriptService";
import { AgentRuntime } from "./agentRuntime";
import { AgentRunService } from "./agentRunService";
import { CodexProviderAdapter } from "./codexProviderAdapter";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-agent-provider-failure-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seedTranscript();
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("AgentRunService provider failure recovery", () => {
  it("keeps previous suggestions when outbound context sanitization fails closed", async () => {
    const runCommand = vi.fn<ProviderCommandRunner>();
    const service = createService(runCommand);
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

    const privateValue = ["agent", "run", "private", "sentinel"].join("-");
    service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: `再分析\u0001${privateValue}`
    });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("failed"));

    const failed = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(failed.run?.errorMessage).toBe("模型分析上下文无法安全清洗");
    expect(failed.run?.errorMessage).not.toContain(privateValue);
    expect(failed.suggestions).toEqual(previousSuggestions);
    expect(runCommand).not.toHaveBeenCalled();
    expect(service.ensureDefault({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.id).toBe(failed.run?.id);
  });
});

function createService(runCommand: ProviderCommandRunner): AgentRunService {
  let index = 0;
  return new AgentRunService({
    database,
    transcriptService: new TranscriptService(database),
    suggestionService: new SuggestionService(database),
    providerConfigService: new ProviderConfigService({ database }),
    runtime: new AgentRuntime([new CodexProviderAdapter({ runCommand })]),
    idFactory: () => `agent-${++index}`
  });
}

function seedTranscript(): void {
  database.db.insert(projects).values({
    id: "project-1",
    name: "Agent provider failure test",
    projectPath: tempDir,
    settingsJson: "{}",
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null
  }).run();
  database.db.insert(mediaAssets).values({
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
  database.db.insert(transcripts).values({
    id: "transcript-1",
    projectId: "project-1",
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
}
