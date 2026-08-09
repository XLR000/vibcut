import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { ProjectService } from "./projectService";

let tempDir: string;
let database: AppDatabase;
let service: ProjectService;
let now = 1_000;
let idIndex = 0;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-project-service-"));
  now = 1_000;
  idIndex = 0;
  database = createAppDatabase(path.join(tempDir, "vibcut.sqlite"));
  service = new ProjectService({
    appDataDir: tempDir,
    database,
    now: () => now,
    idFactory: () => `project-${++idIndex}`
  });
});

afterEach(() => {
  service?.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("ProjectService", () => {
  it("creates a project workspace and recent project entry", () => {
    const project = service.createProject({ name: "  我的口播  " });

    expect(project.id).toBe("project-1");
    expect(project.name).toBe("我的口播");
    expect(fs.existsSync(path.join(project.projectPath, "project.json"))).toBe(true);
    expect(fs.existsSync(path.join(project.projectPath, "media"))).toBe(true);
    expect(fs.existsSync(path.join(project.projectPath, "analysis"))).toBe(true);
    expect(fs.existsSync(path.join(project.projectPath, "timelines"))).toBe(true);
    expect(fs.existsSync(path.join(project.projectPath, "exports"))).toBe(true);
    expect(service.listRecentProjects()).toHaveLength(1);
  });

  it("opens a project and refreshes recent ordering", () => {
    const first = service.createProject({ name: "A" });
    now = 2_000;
    const second = service.createProject({ name: "B" });
    now = 3_000;

    service.openProject(first.id);

    const recentProjects = service.listRecentProjects();
    expect(recentProjects[0]?.id).toBe(first.id);
    expect(recentProjects[1]?.id).toBe(second.id);
  });

  it("removes a project from recent projects without deleting files", () => {
    const project = service.createProject({ name: "A" });

    service.removeRecentProject(project.id);

    expect(service.listRecentProjects()).toHaveLength(0);
    expect(fs.existsSync(project.projectPath)).toBe(true);
  });

  it("persists project defaults before media is imported", () => {
    const project = service.createProject({ name: "Ratio" });
    now = 2_000;

    const updated = service.updateSettings(project.id, { targetAspectRatio: "9:16" });

    expect(updated.settings.targetAspectRatio).toBe("9:16");
    expect(service.openProject(project.id).settings.targetAspectRatio).toBe("9:16");
    expect(JSON.parse(fs.readFileSync(path.join(project.projectPath, "project.json"), "utf8")))
      .toEqual(expect.objectContaining({ settings: expect.objectContaining({ targetAspectRatio: "9:16" }) }));
  });

  it("disables cloud AI by default for new projects", () => {
    const project = service.createProject({ name: "Private by default" });

    expect(project.settings.cloudAiEnabled).toBe(false);
  });

  it("persists an explicit cloud AI opt-in", () => {
    const project = service.createProject({
      name: "Cloud enabled",
      settings: { cloudAiEnabled: true }
    });

    service.close();
    service = new ProjectService({ appDataDir: tempDir });

    expect(service.getProject(project.id).settings.cloudAiEnabled).toBe(true);
  });

  it("preserves a stored cloud AI opt-in when other settings change", () => {
    const project = service.createProject({ settings: { cloudAiEnabled: true } });

    service.updateSettings(project.id, { targetAspectRatio: "9:16" });

    expect(service.getProject(project.id).settings.cloudAiEnabled).toBe(true);
  });

  it("preserves the historical cloud opt-in for legacy settings without the field", () => {
    const project = service.createProject();
    database.sqlite.prepare("UPDATE projects SET settings_json = '{}' WHERE id = ?").run(project.id);

    expect(service.getProject(project.id).settings.cloudAiEnabled).toBe(true);
  });

  it("deletes project files only when explicitly requested", () => {
    const keepFiles = service.createProject({ name: "Keep" });
    const deleteFiles = service.createProject({ name: "Delete" });

    service.deleteProject({ projectId: keepFiles.id, deleteFiles: false });
    service.deleteProject({ projectId: deleteFiles.id, deleteFiles: true });

    expect(fs.existsSync(keepFiles.projectPath)).toBe(true);
    expect(fs.existsSync(deleteFiles.projectPath)).toBe(false);
    expect(service.listRecentProjects()).toHaveLength(0);
  });
});
