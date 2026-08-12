import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import {
  agentRuns,
  mediaAssets,
  projects,
  skillInvocations,
  transcriptSegments,
  transcripts
} from "../../db/schema";
import { ProviderConfigService } from "../providerConfigService";
import { SkillPermissionService } from "../skills/skillPermissionService";
import { SuggestionService } from "../suggestionService";
import { TranscriptService } from "../transcriptService";
import type { AgentRuntime } from "./agentRuntime";
import { AgentRunService, INTERRUPTED_RUN_MESSAGE } from "./agentRunService";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-permission-recovery-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seedBase();
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("Agent permission recovery", () => {
  it("preserves a pending permission request across restart", () => {
    seedPermissionState("awaiting_permission", null);
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const service = createService(analyze);

    const state = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(state.run?.status).toBe("awaiting_permission");
    expect(state.permissionRequest).toEqual(expect.objectContaining({ id: "invocation-1" }));
    expect(analyze).not.toHaveBeenCalled();
  });

  it("fails a legacy half-approved state instead of leaving the run stuck", () => {
    seedPermissionState("running", 1);
    const service = createService(vi.fn().mockResolvedValue({ detections: [], providerType: null }));

    const state = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(state.run).toEqual(expect.objectContaining({
      status: "failed",
      errorMessage: INTERRUPTED_RUN_MESSAGE
    }));
    expect(state.run?.status).toBe("failed");
    expect(state.permissionRequest).toBeNull();
    expect(database.db.select().from(skillInvocations).get()?.status).toBe("failed");
  });

  it.each([
    ["succeeded", "succeeded"],
    ["failed", "failed"],
    ["cancelled", "cancelled"]
  ] as const)("reconciles a historical %s run with a nonterminal invocation exactly once", (
    runStatus,
    invocationStatus
  ) => {
    seedTerminalOrphan(runStatus);

    createService(vi.fn().mockResolvedValue({ detections: [], providerType: null }));

    const repaired = database.db.select().from(skillInvocations).get();
    expect(repaired).toEqual(expect.objectContaining({
      status: invocationStatus,
      updatedAt: 500,
      endedAt: 500
    }));

    createService(vi.fn().mockResolvedValue({ detections: [], providerType: null }));
    expect(database.db.select().from(skillInvocations).get()).toEqual(repaired);
  });
});

function createService(analyze: Pick<AgentRuntime, "analyze">["analyze"]): AgentRunService {
  return new AgentRunService({
    database,
    transcriptService: new TranscriptService(database),
    suggestionService: new SuggestionService(database),
    providerConfigService: new ProviderConfigService({ database }),
    runtime: { analyze },
    skillPermissions: new SkillPermissionService(database),
    now: () => 500
  });
}

function seedTerminalOrphan(status: "succeeded" | "failed" | "cancelled"): void {
  database.db.insert(agentRuns).values({
    id: "run-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    transcriptId: "transcript-1",
    instruction: "分析节奏",
    providerType: null,
    skillName: "脚本 Skill",
    status,
    errorMessage: status === "failed" ? "执行失败" : null,
    createdAt: 2,
    updatedAt: 2,
    completedAt: 2
  }).run();
  database.db.insert(skillInvocations).values({
    id: "invocation-1",
    runId: "run-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    skillPackageId: null,
    skillName: "脚本 Skill",
    skillContent: "规则",
    triggerType: "explicit",
    status: "running",
    permissionsJson: "[]",
    blockedActionsJson: "[]",
    permissionGranted: 1,
    createdAt: 2,
    updatedAt: 2,
    endedAt: null
  }).run();
}

function seedPermissionState(
  status: "awaiting_permission" | "running",
  permissionGranted: number | null
): void {
  database.db.insert(agentRuns).values({
    id: "run-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    transcriptId: "transcript-1",
    instruction: "分析节奏",
    providerType: null,
    skillName: "脚本 Skill",
    status: "awaiting_permission",
    errorMessage: null,
    createdAt: 2,
    updatedAt: 2,
    completedAt: null
  }).run();
  database.db.insert(skillInvocations).values({
    id: "invocation-1",
    runId: "run-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    skillPackageId: null,
    skillName: "脚本 Skill",
    skillContent: "规则",
    triggerType: "explicit",
    status,
    permissionsJson: JSON.stringify({
      permissions: ["read_project_files", "shell"],
      fileAccesses: [
        { scope: "project_copy", mode: "read", path: "项目副本/source.mp4" },
        { scope: "skill_package", mode: "execute", path: "Skill 包/scripts/run.sh" }
      ]
    }),
    blockedActionsJson: "[]",
    permissionGranted,
    createdAt: 2,
    updatedAt: 2,
    endedAt: null
  }).run();
}

function seedBase(): void {
  database.db.insert(projects).values({
    id: "project-1",
    name: "测试",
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
    workingCopyPath: "/tmp/copy.mp4",
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 1,
    durationMs: 1_000,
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
  database.db.insert(transcriptSegments).values({
    id: "segment-1",
    transcriptId: "transcript-1",
    startMs: 0,
    endMs: 1_000,
    text: "测试",
    confidence: null,
    position: 0
  }).run();
}
