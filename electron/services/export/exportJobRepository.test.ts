import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import { mediaAssets, projects, timelineClips, timelines } from "../../db/schema";
import { ExportJobRepository } from "./exportJobRepository";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-export-job-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  database.db.insert(projects).values({
    id: "project-1",
    name: "Export",
    projectPath: tempDir,
    settingsJson: "{}",
    createdAt: 1,
    updatedAt: 1
  }).run();
  database.db.insert(mediaAssets).values({
    id: "asset-1",
    projectId: "project-1",
    sourcePath: path.join(tempDir, "source.mp4"),
    workingCopyPath: path.join(tempDir, "working.mp4"),
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 1,
    durationMs: 10_000,
    resolutionJson: JSON.stringify({ width: 1920, height: 1080 }),
    createdAt: 1
  }).run();
  database.db.insert(timelines).values({
    id: "timeline-1",
    projectId: "project-1",
    mediaAssetId: "asset-1",
    sourceDurationMs: 10_000,
    createdAt: 1,
    updatedAt: 1
  }).run();
  database.db.insert(timelineClips).values({
    id: "clip-1",
    timelineId: "timeline-1",
    sourceAssetId: "asset-1",
    sourceStartMs: 0,
    sourceEndMs: 10_000,
    outputStartMs: 0,
    outputEndMs: 10_000,
    position: 0,
    createdAt: 1,
    updatedAt: 1
  }).run();
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("ExportJobRepository", () => {
  it("persists job state and progress updates", () => {
    const repository = new ExportJobRepository(database, () => 100, () => "export-1");
    const created = repository.create({
      projectId: "project-1",
      mediaAssetId: "asset-1",
      timelineId: "timeline-1",
      resolution: "1080p",
      aspectRatio: "16:9",
      width: 1920,
      height: 1080,
      includeSubtitles: true,
      outputPath: path.join(tempDir, "result.mp4"),
      renderSnapshotJson: "{}"
    });

    expect(created).toMatchObject({
      id: "export-1",
      status: "queued",
      progress: 0,
      phase: "preparing",
      includeSubtitles: true
    });

    repository.update("export-1", {
      status: "running",
      progress: 46,
      phase: "rendering",
      message: "正在渲染",
      startedAt: 100
    });
    repository.update("export-1", {
      status: "succeeded",
      progress: 100,
      phase: "completed",
      message: "导出完成",
      completedAt: 100
    });

    expect(repository.get("export-1")).toMatchObject({
      status: "succeeded",
      progress: 100,
      phase: "completed",
      outputPath: path.join(tempDir, "result.mp4")
    });
    expect(repository.list("project-1", "asset-1")).toHaveLength(1);
  });

  it("marks queued and running jobs as retryable failures after restart", () => {
    const repository = new ExportJobRepository(database, () => 200, () => "export-2");
    repository.create({
      projectId: "project-1",
      mediaAssetId: "asset-1",
      timelineId: "timeline-1",
      resolution: "4k",
      aspectRatio: "9:16",
      width: 2160,
      height: 3840,
      includeSubtitles: false,
      outputPath: path.join(tempDir, "vertical.mp4"),
      renderSnapshotJson: "{}"
    });

    expect(repository.recoverInterrupted()).toBe(1);
    expect(repository.get("export-2")).toMatchObject({
      status: "failed",
      progress: 0,
      phase: "preparing",
      errorMessage: "上次导出被应用退出中断，请重试"
    });
  });
});
