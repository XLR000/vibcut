import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import {
  agentRuns,
  mediaAssets,
  projects,
  skillInvocations,
  skillPackages,
  transcriptSegments,
  transcripts
} from "../../db/schema";
import { SkillPermissionService } from "./skillPermissionService";
import { SkillExecutionService } from "./skillExecutionService";
import { createSkillScriptRunner, type SkillScriptRunner } from "./skillScriptRunner";

let tempDir: string;
let projectRoot: string;
let workingCopyPath: string;
let database: AppDatabase;
let run: ReturnType<typeof vi.fn<SkillScriptRunner>>;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-skill-execution-"));
  projectRoot = path.join(tempDir, "project");
  workingCopyPath = path.join(projectRoot, "media", "working-copy.mp4");
  fs.mkdirSync(path.dirname(workingCopyPath), { recursive: true });
  fs.writeFileSync(workingCopyPath, "video");
  projectRoot = fs.realpathSync(projectRoot);
  workingCopyPath = fs.realpathSync(workingCopyPath);

  const skillRoot = path.join(tempDir, "installed-skill");
  fs.mkdirSync(path.join(skillRoot, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(skillRoot, "scripts", "analyze.sh"), "#!/bin/sh\n");

  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seedDatabase(database, projectRoot, workingCopyPath, skillRoot);
  run = vi.fn<SkillScriptRunner>().mockResolvedValue({
    stdout: JSON.stringify({ schemaVersion: 1, analysisContext: "动态规则" }),
    stderr: ""
  });
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("SkillExecutionService", () => {
  it("resolves the approved invocation context and persists validated output", async () => {
    const service = new SkillExecutionService({ database, runner: run, now: () => 200 });

    expect(await service.execute(input())).toEqual({
      schemaVersion: 1,
      analysisContext: "动态规则"
    });
    expect(run).toHaveBeenCalledWith(expect.objectContaining({
      projectRoot,
      scriptPath: expect.stringMatching(/scripts\/analyze\.sh$/u),
      workingCopyPath,
      outputDirectory: null,
      allowNetwork: false
    }));
    expect(database.db.select().from(skillInvocations).get()).toEqual(expect.objectContaining({
      scriptOutputJson: JSON.stringify({ schemaVersion: 1, analysisContext: "动态规则" }),
      scriptError: null
    }));
    expect(JSON.parse(run.mock.calls[0][0].stdin)).not.toHaveProperty("sourcePath");
  });

  it("rejects execution without an approved invocation", async () => {
    database.db.update(skillInvocations).set({ permissionGranted: 0 })
      .where(eq(skillInvocations.id, "invocation-1")).run();
    const unapprovedService = new SkillExecutionService({ database, runner: run });

    await expect(unapprovedService.execute(input())).rejects.toThrow("尚未获得本次执行授权");
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects execution when the selected package was removed", async () => {
    database.db.update(skillPackages).set({ deletedAt: 100 })
      .where(eq(skillPackages.id, "package-1")).run();
    const deletedPackageService = new SkillExecutionService({ database, runner: run });

    await expect(deletedPackageService.execute(input())).rejects.toThrow("Skill 已卸载或安装文件丢失");
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects an invocation whose persisted context differs from its run", async () => {
    database.db.insert(projects).values({
      id: "project-2",
      name: "Other project",
      projectPath: projectRoot,
      settingsJson: "{}",
      createdAt: 1,
      updatedAt: 1,
      deletedAt: null
    }).run();
    database.db.update(skillInvocations).set({ projectId: "project-2" })
      .where(eq(skillInvocations.id, "invocation-1")).run();
    const mismatchedService = new SkillExecutionService({ database, runner: run });

    await expect(mismatchedService.execute(input())).rejects.toThrow("Skill 调用上下文不一致");
    expect(run).not.toHaveBeenCalled();
  });

  it("does not grant an output directory without write permission", async () => {
    const noWriteRun = vi.fn<SkillScriptRunner>().mockResolvedValue({
      stdout: JSON.stringify({ schemaVersion: 1, analysisContext: "动态规则" }),
      stderr: ""
    });
    const service = new SkillExecutionService({ database, runner: noWriteRun });

    await service.execute(input());

    expect(noWriteRun.mock.calls[0][0].outputDirectory).toBeNull();
  });

  it("creates a per-invocation output directory only with write permission", async () => {
    setPermissions(["write_project_files"]);
    const writeRun = vi.fn<SkillScriptRunner>().mockResolvedValue({
      stdout: JSON.stringify({ schemaVersion: 1, analysisContext: "动态规则" }),
      stderr: ""
    });
    const service = new SkillExecutionService({ database, runner: writeRun });

    await service.execute(input());

    expect(writeRun.mock.calls[0][0].outputDirectory)
      .toMatch(/analysis\/skill-runs\/invocation-1$/u);
    expect(fs.statSync(writeRun.mock.calls[0][0].outputDirectory!).isDirectory()).toBe(true);
    expect(new SkillPermissionService(database).getForRun("run-1")?.fileAccesses).toContainEqual({
      scope: "skill_output",
      mode: "write",
      path: "项目分析/Skill 输出/本次调用"
    });
  });

  it("rejects an output root that escapes the canonical project through a symlink", async () => {
    setPermissions(["write_project_files"]);
    const outsideRoot = path.join(tempDir, "outside");
    fs.mkdirSync(outsideRoot);
    fs.symlinkSync(outsideRoot, path.join(projectRoot, "analysis"));
    const service = new SkillExecutionService({ database, runner: run });

    await expect(service.execute(input())).rejects.toThrow("Skill 调用上下文不一致");
    expect(run).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(outsideRoot, "skill-runs"))).toBe(false);
    expect(fs.existsSync(path.join(outsideRoot, "skill-runs", "invocation-1"))).toBe(false);
  });

  it("has the runner reject a post-service output-root symlink replacement before spawn", async () => {
    setPermissions(["write_project_files"]);
    const outsideRoot = path.join(tempDir, "outside");
    const outsideOutput = path.join(outsideRoot, "skill-runs", "invocation-1");
    fs.mkdirSync(outsideOutput, { recursive: true });
    const displacedAnalysis = path.join(tempDir, "displaced-analysis");
    let spawned = false;
    const runnerPreflight = createSkillScriptRunner({
      spawnImpl: () => {
        spawned = true;
        throw new Error("spawn must not run");
      }
    });
    const raceRunner: SkillScriptRunner = async (runnerInput) => {
      fs.renameSync(path.join(projectRoot, "analysis"), displacedAnalysis);
      fs.symlinkSync(outsideRoot, path.join(projectRoot, "analysis"));
      return runnerPreflight(runnerInput);
    };
    const service = new SkillExecutionService({ database, runner: raceRunner });

    await expect(service.execute(input())).rejects.toThrow("Skill 输出目录越界");
    expect(spawned).toBe(false);
    expect(fs.readdirSync(outsideOutput)).toEqual([]);
  });

  it("grants network access only for a declared network permission", async () => {
    setPermissions(["network"]);
    const networkRun = vi.fn<SkillScriptRunner>().mockResolvedValue({
      stdout: JSON.stringify({ schemaVersion: 1, analysisContext: "动态规则" }),
      stderr: ""
    });
    const service = new SkillExecutionService({ database, runner: networkRun });

    await service.execute(input());

    expect(networkRun.mock.calls[0][0].allowNetwork).toBe(true);
  });

  it("grants network access for external API permission", async () => {
    setPermissions(["external_api"]);
    const externalApiRun = vi.fn<SkillScriptRunner>().mockResolvedValue({
      stdout: JSON.stringify({ schemaVersion: 1, analysisContext: "动态规则" }),
      stderr: ""
    });
    const service = new SkillExecutionService({ database, runner: externalApiRun });

    await service.execute(input());

    expect(externalApiRun.mock.calls[0][0].allowNetwork).toBe(true);
  });

  it("rejects an invocation ID path traversal without creating a sibling output directory", async () => {
    setPermissions(["write_project_files"]);
    database.db.update(skillInvocations).set({ id: "../outside" })
      .where(eq(skillInvocations.id, "invocation-1")).run();
    const service = new SkillExecutionService({ database, runner: run });

    await expect(service.execute(input())).rejects.toThrow("Skill 调用上下文不一致");
    expect(run).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(projectRoot, "analysis", "outside"))).toBe(false);
  });

  it("persists a safe execution error when script output is invalid", async () => {
    const invalidOutputRun = vi.fn<SkillScriptRunner>().mockResolvedValue({ stdout: "not-json", stderr: "" });
    const invalidOutputService = new SkillExecutionService({ database, runner: invalidOutputRun });

    await expect(invalidOutputService.execute(input())).rejects.toThrow("输出不是有效 JSON");
    expect(database.db.select().from(skillInvocations).get()?.scriptOutputJson).toBeNull();
    expect(database.db.select().from(skillInvocations).get()?.scriptError).toContain("输出不是有效 JSON");
  });

  it("persists and summarizes unknown runner failures as a generic safe message", async () => {
    const leaked = "Skill /Users/alice/private API_KEY=secret";
    const leakingRunner = vi.fn<SkillScriptRunner>().mockRejectedValue(new Error(leaked));
    const service = new SkillExecutionService({ database, runner: leakingRunner });

    await expect(service.execute(input())).rejects.toThrow("Skill 脚本执行失败");

    const invocation = database.db.select().from(skillInvocations).get()!;
    const summary = new SkillPermissionService(database).getForRun("run-1");
    expect(invocation.scriptError).toBe("Skill 脚本执行失败");
    expect(summary?.scriptError).toBe("Skill 脚本执行失败");
    expect(JSON.stringify({ invocation, summary })).not.toContain("/Users/alice");
    expect(JSON.stringify({ invocation, summary })).not.toContain("API_KEY=secret");
  });
});

function input(): { runId: string; instruction: string; transcript: TranscriptSummary } {
  return { runId: "run-1", instruction: "请动态分析", transcript: transcript() };
}

function transcript(): TranscriptSummary {
  return {
    id: "transcript-1",
    projectId: "project-1",
    mediaAssetId: "media-1",
    sourceAssetId: null,
    language: "zh",
    confidence: null,
    createdAt: 1,
    updatedAt: 1,
    segments: [{
      id: "segment-1",
      transcriptId: "transcript-1",
      startMs: 0,
      endMs: 1_000,
      text: "测试字幕",
      confidence: null,
      position: 0
    }]
  };
}

function setPermissions(permissions: string[]): void {
  database.db.update(skillInvocations).set({ permissionsJson: JSON.stringify(permissions) })
    .where(eq(skillInvocations.id, "invocation-1")).run();
}

function seedDatabase(
  database: AppDatabase,
  projectRoot: string,
  workingCopyPath: string,
  skillRoot: string
): void {
  database.db.insert(projects).values({ id: "project-1", name: "Test", projectPath: projectRoot, settingsJson: "{}", createdAt: 1, updatedAt: 1, deletedAt: null }).run();
  database.db.insert(mediaAssets).values({ id: "media-1", projectId: "project-1", sourcePath: path.join(projectRoot, "source.mp4"), workingCopyPath, fileName: "working-copy.mp4", fileType: "video", mimeType: "video/mp4", sizeBytes: 1, durationMs: 1_000, resolutionJson: null, createdAt: 1 }).run();
  database.db.insert(transcripts).values({ id: "transcript-1", projectId: "project-1", mediaAssetId: "media-1", sourceAssetId: null, language: "zh", confidence: null, createdAt: 1, updatedAt: 1 }).run();
  database.db.insert(transcriptSegments).values({ id: "segment-1", transcriptId: "transcript-1", startMs: 0, endMs: 1_000, text: "测试字幕", confidence: null, position: 0 }).run();
  database.db.insert(agentRuns).values({ id: "run-1", projectId: "project-1", mediaAssetId: "media-1", transcriptId: "transcript-1", instruction: "请动态分析", providerType: null, skillName: "Test Skill", status: "running", errorMessage: null, createdAt: 1, updatedAt: 1, completedAt: null }).run();
  database.db.insert(skillPackages).values({ id: "package-1", name: "Test Skill", description: "Test", version: null, sourceType: "directory", installPath: skillRoot, manifestJson: "{}", permissionsJson: "[]", blockedActionsJson: "[]", fileTreeJson: JSON.stringify(["SKILL.md", "scripts/analyze.sh"]), enabled: 1, hasScripts: 1, createdAt: 1, updatedAt: 1, deletedAt: null }).run();
  database.db.insert(skillInvocations).values({ id: "invocation-1", runId: "run-1", projectId: "project-1", mediaAssetId: "media-1", skillPackageId: "package-1", skillName: "Test Skill", skillContent: "dynamic rules", triggerType: "explicit", status: "running", permissionsJson: "[]", blockedActionsJson: "[]", permissionGranted: 1, createdAt: 1, updatedAt: 1, endedAt: null }).run();
}
