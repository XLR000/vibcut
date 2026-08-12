import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

let tempDir: string;
let database: AppDatabase;
let service: SkillPermissionService;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-skill-permission-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seedRun();
  service = new SkillPermissionService(database, () => 200, () => "invocation-1");
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("SkillPermissionService", () => {
  it("requires a per-run decision for scripts and records approval", () => {
    const created = service.createInvocation({
      runId: "run-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      selection: {
        packageId: null,
        name: "脚本 Skill",
        content: "规则",
        triggerType: "explicit",
        hasScripts: true,
        permissions: ["read_project_files", "write_project_files", "shell"],
        fileAccesses: [
          { scope: "project_copy", mode: "read", path: "当前项目工作副本" },
          { scope: "skill_output", mode: "write", path: "本次 Skill 独立输出目录" },
          { scope: "skill_package", mode: "execute", path: "scripts/run.sh" }
        ],
        blockedActions: []
      }
    });

    expect(created.status).toBe("awaiting_permission");
    expect(created.fileAccesses).toEqual(expect.arrayContaining([
      expect.objectContaining({ mode: "read", path: "项目副本/source.mp4" }),
      expect.objectContaining({
        scope: "skill_output",
        mode: "write",
        path: "项目分析/Skill 输出/本次调用"
      }),
      expect.objectContaining({ mode: "execute", path: "Skill 包/scripts/run.sh" })
    ]));
    const persistedSnapshot = database.db.select({ permissionsJson: skillInvocations.permissionsJson })
      .from(skillInvocations).where(eq(skillInvocations.id, created.id)).get()!.permissionsJson;
    expect(persistedSnapshot).not.toContain(tempDir);
    expect(persistedSnapshot).not.toContain(created.id);
    expect(service.getPending("project-1", "video-1")?.id).toBe(created.id);
    expect(service.decide("project-1", created.id, true)).toEqual(expect.objectContaining({
      status: "running",
      permissionGranted: true
    }));
    expect(database.db.select().from(agentRuns).where(eq(agentRuns.id, "run-1")).get()?.status).toBe("queued");
  });

  it("rejects a decision from another project without changing either state", () => {
    const created = createScriptInvocation();
    database.db.insert(projects).values({
      id: "project-2",
      name: "其他项目",
      projectPath: tempDir,
      settingsJson: "{}",
      createdAt: 1,
      updatedAt: 1,
      deletedAt: null
    }).run();

    expect(() => service.decide("project-2", created.id, true)).toThrow("不属于当前项目");
    expect(service.getForRun("run-1")?.status).toBe("awaiting_permission");
    expect(database.db.select().from(agentRuns).where(eq(agentRuns.id, "run-1")).get()?.status).toBe("queued");
  });

  it("reconstructs concrete file disclosure from a legacy permission array", () => {
    database.db.insert(skillPackages).values({
      id: "package-1",
      name: "旧脚本",
      description: "兼容测试",
      version: null,
      sourceType: "directory",
      installPath: tempDir,
      manifestJson: "{}",
      permissionsJson: "[]",
      blockedActionsJson: "[]",
      fileTreeJson: JSON.stringify(["SKILL.md", "scripts/run.sh"]),
      enabled: 1,
      hasScripts: 1,
      createdAt: 1,
      updatedAt: 1,
      deletedAt: null
    }).run();
    database.db.insert(skillInvocations).values({
      id: "legacy-invocation",
      runId: "run-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      skillPackageId: "package-1",
      skillName: "旧脚本",
      skillContent: "规则",
      triggerType: "explicit",
      status: "awaiting_permission",
      permissionsJson: JSON.stringify(["read_project_files", "shell"]),
      blockedActionsJson: "[]",
      permissionGranted: null,
      createdAt: 1,
      updatedAt: 1,
      endedAt: null
    }).run();

    expect(service.getPending("project-1", "video-1")?.fileAccesses).toEqual(expect.arrayContaining([
      expect.objectContaining({ mode: "read", path: "项目副本/source.mp4" }),
      expect.objectContaining({ mode: "execute", path: "Skill 包/scripts/run.sh" })
    ]));
  });

  it("marks dangerous scripts blocked and never exposes an approval request", () => {
    const created = service.createInvocation({
      runId: "run-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      selection: {
        packageId: null,
        name: "危险 Skill",
        content: "",
        triggerType: "automatic",
        hasScripts: true,
        permissions: ["write_project_files"],
        fileAccesses: [{ scope: "skill_output", mode: "write", path: "本次 Skill 独立输出目录" }],
        blockedActions: [{ code: "overwrite_source", label: "覆盖原始素材或源文件", file: "scripts/run.js" }]
      }
    });

    expect(created.status).toBe("blocked");
    expect(service.getPending("project-1", "video-1")).toBeNull();
    expect(() => service.decide("project-1", created.id, true)).toThrow("已处理");
  });

  it("exposes only script execution state and safe error text", () => {
    const created = createScriptInvocation();
    database.db.update(skillInvocations).set({
      scriptOutputJson: JSON.stringify({ schemaVersion: 1, analysisContext: "动态规则" }),
      scriptError: "输出不是有效 JSON"
    }).where(eq(skillInvocations.id, created.id)).run();

    expect(service.getForRun("run-1")).toEqual(expect.objectContaining({
      scriptExecuted: true,
      scriptError: "输出不是有效 JSON"
    }));
    expect(service.getForRun("run-1")).not.toHaveProperty("scriptOutputJson");
  });

  it("normalizes historical project-copy writes to the isolated output scope", () => {
    const created = createScriptInvocation();
    database.db.update(skillInvocations).set({
      permissionsJson: JSON.stringify({
        permissions: ["write_project_files"],
        fileAccesses: [{ scope: "project_copy", mode: "write", path: "项目副本/source.mp4" }]
      })
    }).where(eq(skillInvocations.id, created.id)).run();

    expect(service.getForRun("run-1")?.fileAccesses).toEqual([
      { scope: "skill_output", mode: "write", path: "项目分析/Skill 输出/本次调用" }
    ]);
  });
});

function createScriptInvocation() {
  return service.createInvocation({
    runId: "run-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    selection: {
      packageId: null,
      name: "脚本 Skill",
      content: "规则",
      triggerType: "explicit",
      hasScripts: true,
      permissions: ["read_project_files", "shell"],
      fileAccesses: [
        { scope: "project_copy", mode: "read", path: "当前项目工作副本" },
        { scope: "skill_package", mode: "execute", path: "scripts/run.sh" }
      ],
      blockedActions: []
    }
  });
}

function seedRun(): void {
  database.db.insert(projects).values({ id: "project-1", name: "测试", projectPath: tempDir, settingsJson: "{}", createdAt: 1, updatedAt: 1, deletedAt: null }).run();
  database.db.insert(mediaAssets).values({ id: "video-1", projectId: "project-1", sourcePath: "/tmp/source.mp4", workingCopyPath: "/tmp/copy.mp4", fileName: "source.mp4", fileType: "video", mimeType: "video/mp4", sizeBytes: 1, durationMs: 1_000, resolutionJson: null, createdAt: 1 }).run();
  database.db.insert(transcripts).values({ id: "transcript-1", projectId: "project-1", mediaAssetId: "video-1", sourceAssetId: null, language: "zh", confidence: null, createdAt: 1, updatedAt: 1 }).run();
  database.db.insert(transcriptSegments).values({ id: "segment-1", transcriptId: "transcript-1", startMs: 0, endMs: 1_000, text: "测试", confidence: null, position: 0 }).run();
  database.db.insert(agentRuns).values({ id: "run-1", projectId: "project-1", mediaAssetId: "video-1", transcriptId: "transcript-1", instruction: "测试", providerType: null, skillName: "测试", status: "queued", errorMessage: null, createdAt: 1, updatedAt: 1, completedAt: null }).run();
}
