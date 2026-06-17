import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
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
    now: () => 1_000
  });
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
  idIndex = 0;
});

describe("MediaImportService", () => {
  it("copies supported files into the project media directory", () => {
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "fake-video", "utf8");
    const project = projectService.createProject({ name: "Import" });

    const [asset] = mediaImportService.importFiles({
      projectId: project.id,
      filePaths: [sourcePath]
    });

    expect(asset?.fileType).toBe("video");
    expect(asset?.sourcePath).toBe(sourcePath);
    expect(asset?.workingCopyPath).not.toBe(sourcePath);
    expect(fs.readFileSync(sourcePath, "utf8")).toBe("fake-video");
    expect(fs.readFileSync(asset?.workingCopyPath ?? "", "utf8")).toBe("fake-video");
  });

  it("rejects unsupported files", () => {
    const sourcePath = path.join(tempDir, "notes.txt");
    fs.writeFileSync(sourcePath, "nope", "utf8");
    const project = projectService.createProject({ name: "Reject" });

    expect(() =>
      mediaImportService.importFiles({ projectId: project.id, filePaths: [sourcePath] })
    ).toThrow("仅支持 MP4、MOV、SRT、VTT 文件");
  });
});
