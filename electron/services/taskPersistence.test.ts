import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { MediaImportService } from "./mediaImportService";
import { MediaTaskQueue } from "./mediaTaskQueue";
import { ProjectService } from "./projectService";
import { TranscriptionTaskQueue } from "./transcription/transcriptionTaskQueue";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-task-persistence-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("task persistence", () => {
  it("restores a completed preview task and its cached preview path", async () => {
    const { asset, project } = await createVideo();
    const previewPath = path.join(tempDir, "preview.mp4");
    fs.writeFileSync(previewPath, "preview");
    const queue = new MediaTaskQueue(database);
    queue.start(
      { projectId: project.id, assetId: asset.id },
      async () => ({
        previewPath,
        previewUrl: `vibcut-media://preview/${asset.id}`
      })
    );
    await waitFor(() => queue.list(project.id)[0]?.status === "succeeded");

    const restored = new MediaTaskQueue(database);

    expect(restored.list(project.id)[0]).toMatchObject({
      assetId: asset.id,
      status: "succeeded",
      previewUrl: `vibcut-media://preview/${asset.id}`
    });
    expect(restored.getPreviewPathForAsset(asset.id)).toBe(previewPath);
  });

  it("persists cancellation and marks interrupted work as failed after restart", async () => {
    const { asset, project } = await createVideo();
    const queue = new TranscriptionTaskQueue(database);
    queue.start(
      {
        projectId: project.id,
        mediaAssetId: asset.id,
        providerId: "local-whisper",
        cloudConsent: false
      },
      () => new Promise<string>(() => undefined)
    );
    await waitFor(() => queue.list(project.id)[0]?.status === "running");

    const restored = new TranscriptionTaskQueue(database);
    expect(restored.list(project.id)[0]).toMatchObject({
      status: "failed",
      errorMessage: "应用已重启，请重试本地转写"
    });

    const active = new TranscriptionTaskQueue(database);
    const task = active.start(
      {
        projectId: project.id,
        mediaAssetId: asset.id,
        providerId: "local-whisper",
        cloudConsent: false
      },
      () => new Promise<string>(() => undefined)
    );
    active.cancelForMedia(project.id, asset.id);
    expect(active.list(project.id).find((item) => item.id === task.id)?.status).toBe("cancelled");
    expect(
      new TranscriptionTaskQueue(database)
        .list(project.id)
        .find((item) => item.id === task.id)?.status
    ).toBe("cancelled");
  });
});

async function createVideo() {
  const projects = new ProjectService({ appDataDir: tempDir, database });
  const media = new MediaImportService({ database, projectService: projects });
  const project = projects.createProject();
  const sourcePath = path.join(tempDir, `source-${project.id}.mp4`);
  fs.writeFileSync(sourcePath, "video");
  const [asset] = await media.importFiles({
    projectId: project.id,
    filePaths: [sourcePath]
  });
  return { asset, project };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let index = 0; index < 50; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Condition was not met");
}
