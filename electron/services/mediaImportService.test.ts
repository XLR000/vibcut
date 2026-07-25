import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { mediaAssets } from "../db/schema";
import { MediaImportService } from "./mediaImportService";
import { ProjectService } from "./projectService";

let tempDir: string;
let database: AppDatabase;
let projectService: ProjectService;
let mediaImportService: MediaImportService;
let idIndex = 0;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-media-import-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  projectService = new ProjectService({
    appDataDir: tempDir,
    database,
    idFactory: () => `project-${++idIndex}`
  });
  mediaImportService = new MediaImportService({
    database,
    projectService,
    idFactory: () => `asset-${++idIndex}`,
    now: () => 1_000,
    probeMedia: async () => ({ durationMs: 60_000, width: 1920, height: 1080 })
  });
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
  idIndex = 0;
});

describe("MediaImportService", () => {
  it("copies supported files and stores probed metadata", async () => {
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "fake-video", "utf8");
    const project = projectService.createProject({ name: "Import" });

    const [asset] = await mediaImportService.importFiles({
      projectId: project.id,
      filePaths: [sourcePath]
    });

    expect(asset?.fileType).toBe("video");
    expect(asset?.sourcePath).toBe(sourcePath);
    expect(asset?.workingCopyPath).not.toBe(sourcePath);
    expect(asset?.durationMs).toBe(60_000);
    expect(asset?.width).toBe(1920);
    expect(asset?.height).toBe(1080);
    expect(fs.readFileSync(sourcePath, "utf8")).toBe("fake-video");
    expect(fs.readFileSync(asset?.workingCopyPath ?? "", "utf8")).toBe("fake-video");
  });

  it("rejects unsupported files", async () => {
    const sourcePath = path.join(tempDir, "notes.txt");
    fs.writeFileSync(sourcePath, "nope", "utf8");
    const project = projectService.createProject({ name: "Reject" });

    await expect(
      mediaImportService.importFiles({ projectId: project.id, filePaths: [sourcePath] })
    ).rejects.toThrow("仅支持 MP4、MOV、SRT、VTT 文件");
  });

  it("rolls back the whole batch when one file is unsupported", async () => {
    const videoPath = path.join(tempDir, "source.mp4");
    const textPath = path.join(tempDir, "notes.txt");
    fs.writeFileSync(videoPath, "fake-video", "utf8");
    fs.writeFileSync(textPath, "nope", "utf8");
    const project = projectService.createProject({ name: "Atomic" });
    const mediaDir = projectService.getWorkspacePaths(project.projectPath).mediaDir;

    await expect(
      mediaImportService.importFiles({
        projectId: project.id,
        filePaths: [videoPath, textPath]
      })
    ).rejects.toThrow("仅支持 MP4、MOV、SRT、VTT 文件");

    expect(mediaImportService.listProjectAssets(project.id)).toEqual([]);
    expect(fs.readdirSync(mediaDir)).toEqual([]);
    expect(fs.readFileSync(videoPath, "utf8")).toBe("fake-video");
  });

  it("rejects a batch longer than 30 minutes without copying files", async () => {
    const firstPath = path.join(tempDir, "first.mp4");
    const secondPath = path.join(tempDir, "second.mov");
    fs.writeFileSync(firstPath, "first", "utf8");
    fs.writeFileSync(secondPath, "second", "utf8");
    const project = projectService.createProject({ name: "Duration" });
    const mediaDir = projectService.getWorkspacePaths(project.projectPath).mediaDir;
    const durationService = new MediaImportService({
      database,
      projectService,
      idFactory: () => `duration-${++idIndex}`,
      probeMedia: async () => ({ durationMs: 16 * 60 * 1_000, width: 1920, height: 1080 })
    });

    await expect(
      durationService.importFiles({
        projectId: project.id,
        filePaths: [firstPath, secondPath]
      })
    ).rejects.toThrow("视频总时长超过 30 分钟");

    expect(durationService.listProjectAssets(project.id)).toEqual([]);
    expect(fs.readdirSync(mediaDir)).toEqual([]);
  });

  it("enforces the 30 minute limit across separate imports", async () => {
    const firstPath = path.join(tempDir, "first.mp4");
    const secondPath = path.join(tempDir, "second.mov");
    fs.writeFileSync(firstPath, "first", "utf8");
    fs.writeFileSync(secondPath, "second", "utf8");
    const project = projectService.createProject({ name: "Cumulative Duration" });
    const durationService = new MediaImportService({
      database,
      projectService,
      idFactory: () => `cumulative-${++idIndex}`,
      probeMedia: async () => ({
        durationMs: 16 * 60 * 1_000,
        width: 1920,
        height: 1080
      })
    });

    await durationService.importFiles({
      projectId: project.id,
      filePaths: [firstPath]
    });
    await expect(
      durationService.importFiles({
        projectId: project.id,
        filePaths: [secondPath]
      })
    ).rejects.toThrow("视频总时长超过 30 分钟");

    expect(durationService.listProjectAssets(project.id)).toHaveLength(1);
    expect(fs.readdirSync(projectService.getWorkspacePaths(project.projectPath).mediaDir))
      .toHaveLength(1);
  });

  it("removes copied files when the database transaction fails", async () => {
    const existingProject = projectService.createProject({ name: "Existing" });
    const importProject = projectService.createProject({ name: "Transaction" });
    const sourcePath = path.join(tempDir, "transaction.mp4");
    const existingCopyPath = path.join(tempDir, "existing-copy.mp4");
    fs.writeFileSync(sourcePath, "new-video", "utf8");
    fs.writeFileSync(existingCopyPath, "existing-video", "utf8");
    database.db
      .insert(mediaAssets)
      .values({
        id: "duplicate-asset",
        projectId: existingProject.id,
        sourcePath: existingCopyPath,
        workingCopyPath: existingCopyPath,
        fileName: "existing-copy.mp4",
        fileType: "video",
        mimeType: "video/mp4",
        sizeBytes: 14,
        durationMs: null,
        resolutionJson: null,
        createdAt: 1
      })
      .run();
    const transactionService = new MediaImportService({
      database,
      projectService,
      idFactory: () => "duplicate-asset",
      now: () => 2_000,
      probeMedia: async () => ({ durationMs: 1_000, width: 1280, height: 720 })
    });
    const mediaDir = projectService.getWorkspacePaths(importProject.projectPath).mediaDir;

    await expect(
      transactionService.importFiles({
        projectId: importProject.id,
        filePaths: [sourcePath]
      })
    ).rejects.toThrow();

    expect(transactionService.listProjectAssets(importProject.id)).toEqual([]);
    expect(fs.readdirSync(mediaDir)).toEqual([]);
    expect(fs.readFileSync(sourcePath, "utf8")).toBe("new-video");
  });

  it("removes the project copy without deleting the original file", async () => {
    const sourcePath = path.join(tempDir, "source.mov");
    fs.writeFileSync(sourcePath, "original-video", "utf8");
    const project = projectService.createProject({ name: "Remove" });
    const [asset] = await mediaImportService.importFiles({
      projectId: project.id,
      filePaths: [sourcePath]
    });

    mediaImportService.removeAsset({
      projectId: project.id,
      assetId: asset?.id ?? ""
    });

    expect(mediaImportService.listProjectAssets(project.id)).toEqual([]);
    expect(fs.existsSync(asset?.workingCopyPath ?? "")).toBe(false);
    expect(fs.readFileSync(sourcePath, "utf8")).toBe("original-video");
  });

  it("refuses to delete a working copy outside the project media directory", () => {
    const sourcePath = path.join(tempDir, "source.mov");
    const outsidePath = path.join(tempDir, "outside.mov");
    fs.writeFileSync(sourcePath, "source-video", "utf8");
    fs.writeFileSync(outsidePath, "outside-video", "utf8");
    const project = projectService.createProject({ name: "Guard" });
    database.db
      .insert(mediaAssets)
      .values({
        id: "guarded-asset",
        projectId: project.id,
        sourcePath,
        workingCopyPath: outsidePath,
        fileName: "outside.mov",
        fileType: "video",
        mimeType: "video/quicktime",
        sizeBytes: 13,
        durationMs: null,
        resolutionJson: null,
        createdAt: 1
      })
      .run();

    expect(() =>
      mediaImportService.removeAsset({
        projectId: project.id,
        assetId: "guarded-asset"
      })
    ).toThrow("工作副本路径异常，已阻止删除");

    expect(fs.readFileSync(outsidePath, "utf8")).toBe("outside-video");
    expect(mediaImportService.listProjectAssets(project.id)).toHaveLength(1);
  });
});
