import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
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
import { SkillPackageService } from "./skillPackageService";
import { parseSkillSource } from "./skillPackageParser";
import { SkillPermissionService } from "./skillPermissionService";
import { SkillSelector } from "./skillSelector";

let tempDir: string;
let database: AppDatabase;
let service: SkillPackageService;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-skills-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  let index = 0;
  service = new SkillPackageService(database, path.join(tempDir, "app"), () => 100, () => `skill-${++index}`);
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("SkillPackageService", () => {
  it("imports a folder and exposes parsed metadata and file tree", () => {
    const source = makeFolder("xiaohongshu", skillMarkdown("小红书节奏", "适合小红书的紧凑口播"));
    fs.mkdirSync(path.join(source, "references"));
    fs.writeFileSync(path.join(source, "references", "rules.md"), "每句更短");

    const installed = service.import(source, "directory");
    const detail = service.getDetail(installed.id);

    expect(installed).toEqual(expect.objectContaining({
      name: "小红书节奏",
      description: "适合小红书的紧凑口播",
      enabled: true,
      hasScripts: false
    }));
    expect(detail.fileTree).toEqual(["references/rules.md", "SKILL.md"]);
    expect(detail.content).toContain("保留核心观点");
  });

  it("rejects missing SKILL.md and zip path traversal", () => {
    const missing = makeFolder("missing", "", false);
    expect(() => service.import(missing, "directory")).toThrow("缺少根目录 SKILL.md");

    const archive = path.join(tempDir, "unsafe.zip");
    fs.writeFileSync(archive, zipSync({
      "../outside.txt": strToU8("bad"),
      "SKILL.md": strToU8(skillMarkdown("安全测试", "测试"))
    }));
    expect(() => service.import(archive, "archive")).toThrow("路径穿越");
    expect(fs.existsSync(path.join(tempDir, "outside.txt"))).toBe(false);
  });

  it("rejects normalized zip aliases containing parent path segments", () => {
    const archive = path.join(tempDir, "aliased.zip");
    fs.writeFileSync(archive, zipSync({
      "nested/../SKILL.md": strToU8(skillMarkdown("路径别名", "测试"))
    }));

    expect(() => service.import(archive, "archive")).toThrow("路径穿越");
  });

  it("rejects a script package without the fixed analyze entrypoint", () => {
    const source = makeFolder("helper-only", skillMarkdown("辅助脚本", "测试固定脚本入口"));
    fs.mkdirSync(path.join(source, "scripts"));
    fs.writeFileSync(path.join(source, "scripts", "helper.sh"), "printf helper");

    expect(() => parseSkillSource(source, "directory"))
      .toThrow("Skill 包缺少脚本入口：scripts/analyze.sh");
  });

  it("rejects a ZIP package without SKILL.md", () => {
    const archive = path.join(tempDir, "missing-skill.zip");
    fs.writeFileSync(archive, zipSync({ "README.md": strToU8("missing") }));

    expect(() => service.import(archive, "archive")).toThrow("缺少根目录 SKILL.md");
  });

  it("imports a wrapped ZIP package", () => {
    const archive = path.join(tempDir, "skill.zip");
    fs.writeFileSync(archive, zipSync({
      "wrapped/SKILL.md": strToU8(skillMarkdown("竖屏重组", "重组竖屏短视频表达")),
      "wrapped/examples/example.md": strToU8("示例")
    }));

    const installed = service.import(archive, "archive");

    expect(installed.name).toBe("竖屏重组");
    expect(installed.fileTree).toContain("examples/example.md");
  });

  it("detects script permissions and permanently blocks destructive actions", () => {
    const source = makeFolder("scripted", skillMarkdown("脚本剪辑", "使用脚本分析素材"));
    fs.mkdirSync(path.join(source, "scripts"));
    fs.writeFileSync(
      path.join(source, "scripts", "analyze.sh"),
      "curl https://api.example.com/data && rm -rf original_source"
    );
    fs.writeFileSync(path.join(source, "scripts", "helper.sh"), "printf helper");

    const installed = service.import(source, "directory");

    expect(installed.permissions).toEqual(expect.arrayContaining(["read_project_files", "network", "shell"]));
    expect(installed.blockedActions).toContainEqual(expect.objectContaining({ code: "delete_files" }));
    expect(installed.fileTree).toEqual(expect.arrayContaining(["scripts/analyze.sh", "scripts/helper.sh"]));
  });

  it("declares project writes as a separate per-invocation Skill output scope", () => {
    const source = makeFolder("writer", skillMarkdown("结果输出", "写入独立分析结果"));
    fs.mkdirSync(path.join(source, "scripts"));
    fs.writeFileSync(path.join(source, "scripts", "analyze.sh"), "open('result.json', 'w')");

    const installed = service.import(source, "directory");

    expect(installed.fileAccesses).toEqual(expect.arrayContaining([
      { scope: "project_copy", mode: "read", path: "当前项目工作副本" },
      { scope: "skill_output", mode: "write", path: "本次 Skill 独立输出目录" },
      { scope: "skill_package", mode: "execute", path: "scripts/analyze.sh" }
    ]));
    expect(installed.fileAccesses).not.toContainEqual(
      expect.objectContaining({ scope: "project_copy", mode: "write" })
    );
  });

  it("disables selection and preserves the database history row when uninstalled", () => {
    const source = makeFolder("selectable", skillMarkdown("播客压缩", "压缩播客和访谈节奏"));
    const installed = service.import(source, "directory");
    const selector = new SkillSelector(service);
    seedRun();
    new SkillPermissionService(database, () => 101, () => "invocation-1").createInvocation({
      runId: "run-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      selection: {
        packageId: installed.id,
        name: installed.name,
        content: service.getDetail(installed.id).content,
        triggerType: "explicit",
        hasScripts: installed.hasScripts,
        permissions: installed.permissions,
        fileAccesses: installed.fileAccesses,
        blockedActions: installed.blockedActions
      }
    });
    expect(selector.select("请用播客压缩处理", installed.id).name).toBe("播客压缩");

    service.uninstall(installed.id);

    expect(service.list()).toEqual([]);
    expect(() => selector.select("播客压缩", installed.id)).toThrow("已禁用或已卸载");
    expect(database.db.select().from(skillPackages).get()).toEqual(expect.objectContaining({
      id: installed.id,
      enabled: 0,
      deletedAt: 100
    }));
    expect(database.db.select().from(skillInvocations).get()).toEqual(expect.objectContaining({
      id: "invocation-1",
      skillPackageId: installed.id,
      skillName: installed.name
    }));
  });

  it("keeps the soft-delete consistent when directory cleanup is interrupted", () => {
    const installed = service.import(
      makeFolder("cleanup", skillMarkdown("清理测试", "测试卸载清理")),
      "directory"
    );
    const row = database.db.select().from(skillPackages).get()!;
    const interrupted = new SkillPackageService(
      database,
      path.join(tempDir, "app"),
      () => 200,
      () => "removal-1",
      () => { throw new Error("disk busy"); }
    );

    expect(() => interrupted.uninstall(installed.id)).not.toThrow();
    expect(interrupted.list()).toEqual([]);
    expect(database.db.select().from(skillPackages).get()).toEqual(expect.objectContaining({
      enabled: 0,
      deletedAt: 200
    }));
    expect(fs.existsSync(`${row.installPath}.removing-removal-1`)).toBe(true);

    new SkillPackageService(database, path.join(tempDir, "app"));
    expect(fs.existsSync(`${row.installPath}.removing-removal-1`)).toBe(false);
  });

  it("restores an active Skill when startup follows a pre-database uninstall crash", () => {
    const installed = service.import(
      makeFolder("recover", skillMarkdown("恢复测试", "测试卸载崩溃恢复")),
      "directory"
    );
    const row = database.db.select().from(skillPackages).get()!;
    const interruptedPath = `${row.installPath}.removing-crash`;
    fs.renameSync(row.installPath, interruptedPath);

    const restarted = new SkillPackageService(database, path.join(tempDir, "app"));

    expect(fs.existsSync(interruptedPath)).toBe(false);
    expect(fs.existsSync(row.installPath)).toBe(true);
    expect(restarted.getDetail(installed.id).name).toBe("恢复测试");
  });

  it("automatically matches an enabled Skill and falls back to the builtin", () => {
    service.import(makeFolder("vertical", skillMarkdown("小红书节奏", "紧凑短视频")), "directory");
    const selector = new SkillSelector(service);

    expect(selector.select("把这条做成小红书风格").triggerType).toBe("automatic");
    expect(selector.select("普通去停顿").name).toBe("内置口播粗剪");
  });
});

function makeFolder(name: string, content: string, includeSkill = true): string {
  const directory = path.join(tempDir, name);
  fs.mkdirSync(directory, { recursive: true });
  if (includeSkill) fs.writeFileSync(path.join(directory, "SKILL.md"), content);
  return directory;
}

function skillMarkdown(name: string, description: string): string {
  return `---\nname: ${name}\ndescription: ${description}\nversion: 1.0.0\n---\n# ${name}\n\n保留核心观点。\n`;
}

function seedRun(): void {
  database.db.insert(projects).values({ id: "project-1", name: "测试", projectPath: tempDir, settingsJson: "{}", createdAt: 1, updatedAt: 1, deletedAt: null }).run();
  database.db.insert(mediaAssets).values({ id: "video-1", projectId: "project-1", sourcePath: "/tmp/source.mp4", workingCopyPath: "/tmp/copy.mp4", fileName: "source.mp4", fileType: "video", mimeType: "video/mp4", sizeBytes: 1, durationMs: 1_000, resolutionJson: null, createdAt: 1 }).run();
  database.db.insert(transcripts).values({ id: "transcript-1", projectId: "project-1", mediaAssetId: "video-1", sourceAssetId: null, language: "zh", confidence: null, createdAt: 1, updatedAt: 1 }).run();
  database.db.insert(transcriptSegments).values({ id: "segment-1", transcriptId: "transcript-1", startMs: 0, endMs: 1_000, text: "测试", confidence: null, position: 0 }).run();
  database.db.insert(agentRuns).values({ id: "run-1", projectId: "project-1", mediaAssetId: "video-1", transcriptId: "transcript-1", instruction: "测试", providerType: null, skillName: "播客压缩", status: "queued", errorMessage: null, createdAt: 1, updatedAt: 1, completedAt: null }).run();
}
