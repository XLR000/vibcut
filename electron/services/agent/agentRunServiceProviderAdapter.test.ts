import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import { mediaAssets, projects, providerConfigs, transcriptSegments, transcripts } from "../../db/schema";
import { ProviderConfigService } from "../providerConfigService";
import { SkillPackageService } from "../skills/skillPackageService";
import { SkillPermissionService } from "../skills/skillPermissionService";
import { SkillSelector } from "../skills/skillSelector";
import { SuggestionService } from "../suggestionService";
import { TranscriptService } from "../transcriptService";
import { AgentRuntime } from "./agentRuntime";
import { AgentRunService } from "./agentRunService";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-agent-provider-contract-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seedTranscript();
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("AgentRunService provider adapter contract", () => {
  it("runs local analysis without placeholder provider adapters", async () => {
    const service = createService(new AgentRuntime([]));

    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "节奏紧一点" });

    await waitForStatus(service, "succeeded");
    expect(service.getState({ projectId: "project-1", mediaAssetId: "video-1" }).suggestions)
      .toContainEqual(expect.objectContaining({ action: "remove_pause", selected: true }));
  });

  it("passes instruction and selected Skill rules as separate runtime fields", async () => {
    const analyze = vi.fn().mockResolvedValue([]);
    const skills = createSkillServices();
    const installed = installSkill(skills.packages);
    const service = createService(new AgentRuntime([{ providerType: "Codex", analyze }]), skills);
    insertConnectedCodexProvider();

    service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "重组这条视频",
      skillId: installed.id
    });

    await waitForStatus(service, "succeeded");
    expect(analyze).toHaveBeenCalledWith(expect.objectContaining({
      instruction: "重组这条视频",
      skillRules: expect.stringContaining("保留核心观点")
    }));
  });

  it("keeps previous suggestions when a connected provider adapter fails", async () => {
    const service = createService(new AgentRuntime([{
      providerType: "Codex",
      analyze: async () => {
        throw new Error("Codex Agent 分析失败");
      }
    }]));
    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "去停顿" });
    await waitForStatus(service, "succeeded");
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
    await waitForStatus(service, "failed");

    const failed = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(failed.run?.errorMessage).toContain("Codex Agent 分析失败");
    expect(failed.suggestions).toEqual(previousSuggestions);
  });
});

function insertConnectedCodexProvider(): void {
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

function createService(
  runtime: Pick<AgentRuntime, "analyze">,
  skills?: ReturnType<typeof createSkillServices>
): AgentRunService {
  let index = 0;
  return new AgentRunService({
    database,
    transcriptService: new TranscriptService(database),
    suggestionService: new SuggestionService(database),
    providerConfigService: new ProviderConfigService({ database }),
    runtime,
    skillSelector: skills?.selector,
    skillPermissions: skills?.permissions,
    idFactory: () => `agent-provider-${++index}`
  });
}

function createSkillServices() {
  const packages = new SkillPackageService(
    database,
    path.join(tempDir, "app-data"),
    Date.now,
    () => "provider-contract-package"
  );
  return {
    packages,
    selector: new SkillSelector(packages),
    permissions: new SkillPermissionService(database, Date.now, () => "provider-contract-invocation")
  };
}

function installSkill(packages: SkillPackageService) {
  const source = path.join(tempDir, "provider-contract-skill");
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(
    path.join(source, "SKILL.md"),
    "---\nname: 短视频重组\ndescription: 重组表达\n---\n# 短视频重组\n\n保留核心观点。\n"
  );
  return packages.import(source, "directory");
}

async function waitForStatus(service: AgentRunService, status: "succeeded" | "failed"): Promise<void> {
  await vi.waitFor(() => expect(service.getState({
    projectId: "project-1",
    mediaAssetId: "video-1"
  }).run?.status).toBe(status));
}

function seedTranscript(): void {
  database.db.insert(projects).values({
    id: "project-1",
    name: "Agent provider contract test",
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
