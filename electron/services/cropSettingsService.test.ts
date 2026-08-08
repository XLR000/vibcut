import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { cropSettings, mediaAssets, projects } from "../db/schema";
import { CropSettingsService } from "./cropSettingsService";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-crop-settings-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  database.db.insert(projects).values({
    id: "project-1",
    name: "画面",
    projectPath: tempDir,
    settingsJson: JSON.stringify({ targetAspectRatio: "9:16" }),
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null
  }).run();
  database.db.insert(mediaAssets).values({
    id: "video-1",
    projectId: "project-1",
    sourcePath: "/tmp/source.mp4",
    workingCopyPath: "/tmp/source.mp4",
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 1,
    durationMs: 1_000,
    resolutionJson: null,
    createdAt: 1
  }).run();
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("CropSettingsService", () => {
  it("uses the project ratio once and persists framing updates", () => {
    const service = new CropSettingsService(database, () => 10, () => "crop-1");
    expect(service.getState({ projectId: "project-1", mediaAssetId: "video-1" }))
      .toEqual(expect.objectContaining({ aspectRatio: "9:16", cropX: 0.5, cropY: 0.5, cropScale: 1 }));

    const updated = service.update({
      projectId: "project-1",
      mediaAssetId: "video-1",
      aspectRatio: "1:1",
      cropX: 0.24,
      cropY: 0.73,
      cropScale: 1.35
    });
    expect(updated).toEqual(expect.objectContaining({
      aspectRatio: "1:1",
      cropX: 0.24,
      cropY: 0.73,
      cropScale: 1.35
    }));
    expect(database.db.select().from(cropSettings).all()).toHaveLength(1);
  });

  it("rejects out-of-range framing values", () => {
    const service = new CropSettingsService(database, () => 10, () => "crop-1");
    expect(() => service.update({
      projectId: "project-1",
      mediaAssetId: "video-1",
      cropX: 1.1
    })).toThrow("超出范围");
    expect(() => service.update({
      projectId: "project-1",
      mediaAssetId: "video-1",
      cropScale: 1.234
    })).toThrow("0.01");
  });
});
