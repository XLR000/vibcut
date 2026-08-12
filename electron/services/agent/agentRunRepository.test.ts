import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import {
  agentRuns,
  agentRunSteps,
  mediaAssets,
  projects,
  skillInvocations,
  transcripts
} from "../../db/schema";
import { AgentRunRepository } from "./agentRunRepository";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-agent-repository-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seedRunningRun();
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("AgentRunRepository terminal transaction", () => {
  it("rolls back run and unfinished steps when invocation finalization fails", () => {
    database.sqlite.exec(`
      CREATE TRIGGER fail_invocation_finalization
      BEFORE UPDATE OF status ON skill_invocations
      WHEN NEW.status IN ('succeeded', 'failed', 'cancelled')
      BEGIN
        SELECT RAISE(ABORT, 'injected invocation finalization failure');
      END;
    `);
    const repository = new AgentRunRepository(database, () => "unused");

    expect(() => repository.finish("run-1", "failed", "执行失败", 200))
      .toThrow("injected invocation finalization failure");

    expect(database.db.select().from(agentRuns).where(eq(agentRuns.id, "run-1")).get())
      .toEqual(expect.objectContaining({ status: "running", completedAt: null }));
    expect(database.db.select().from(agentRunSteps).where(eq(agentRunSteps.runId, "run-1")).get())
      .toEqual(expect.objectContaining({ status: "running", endedAt: null }));
    expect(database.db.select().from(skillInvocations).where(eq(skillInvocations.runId, "run-1")).get())
      .toEqual(expect.objectContaining({ status: "running", endedAt: null }));
  });
});

function seedRunningRun(): void {
  database.db.insert(projects).values({
    id: "project-1",
    name: "事务测试",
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
  database.db.insert(agentRuns).values({
    id: "run-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    transcriptId: "transcript-1",
    instruction: "分析",
    providerType: null,
    skillName: "脚本 Skill",
    status: "running",
    errorMessage: null,
    createdAt: 1,
    updatedAt: 1,
    completedAt: null
  }).run();
  database.db.insert(agentRunSteps).values({
    id: "step-1",
    runId: "run-1",
    key: "analysis",
    label: "分析字幕",
    status: "running",
    message: "执行中",
    position: 0,
    startedAt: 1,
    endedAt: null,
    createdAt: 1,
    updatedAt: 1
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
    createdAt: 1,
    updatedAt: 1,
    endedAt: null
  }).run();
}
