import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import type { FfmpegService } from "./ffmpegService";
import { MediaImportService } from "./mediaImportService";
import { MediaTaskQueue } from "./mediaTaskQueue";
import { MediaTaskService } from "./mediaTaskService";
import { ProjectService } from "./projectService";

let tempDir: string;
let database: AppDatabase;
let projectService: ProjectService;
let mediaImportService: MediaImportService;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-media-task-service-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  projectService = new ProjectService({
    appDataDir: tempDir,
    database,
    idFactory: () => "project-task"
  });
  mediaImportService = new MediaImportService({
    database,
    projectService,
    idFactory: () => "asset-task",
    probeMedia: async () => ({ durationMs: 1_000, width: 640, height: 360 })
  });
});

afterEach(() => {
  database?.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("MediaTaskService", () => {
  it("cleans partial outputs after cancellation without damaging project media", async () => {
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "original-video", "utf8");
    const project = projectService.createProject({ name: "Cancel" });
    const [asset] = await mediaImportService.importFiles({
      projectId: project.id,
      filePaths: [sourcePath]
    });
    const queue = new MediaTaskQueue();
    let previewStarted: () => void = () => undefined;
    const previewStart = new Promise<void>((resolve) => {
      previewStarted = resolve;
    });
    const ffmpeg = {
      probe: vi.fn().mockResolvedValue({ durationMs: 1_000, width: 640, height: 360 }),
      extractAudio: vi.fn(async (_inputPath: string, outputPath: string) => {
        fs.writeFileSync(outputPath, "partial-audio", "utf8");
      }),
      generatePreview: vi.fn(
        async (_inputPath: string, outputPath: string, signal?: AbortSignal) => {
          fs.writeFileSync(outputPath, "partial-preview", "utf8");
          previewStarted();
          await new Promise<void>((_resolve, reject) => {
            signal?.addEventListener("abort", () => reject(new Error("aborted")), {
              once: true
            });
          });
        }
      )
    } as unknown as FfmpegService;
    const service = new MediaTaskService(
      queue,
      ffmpeg,
      mediaImportService,
      projectService
    );

    const task = service.start({ projectId: project.id, assetId: asset.id });
    await previewStart;
    service.cancel(task.id);
    await waitFor(() => queue.list(project.id)[0]?.status === "cancelled");

    const cacheDir = projectService.getWorkspacePaths(project.projectPath).cacheDir;
    await waitFor(
      () => fs.readdirSync(cacheDir).length === 0
    );
    expect(fs.readFileSync(sourcePath, "utf8")).toBe("original-video");
    expect(fs.readFileSync(asset.workingCopyPath, "utf8")).toBe("original-video");
    expect(mediaImportService.listProjectAssets(project.id)).toHaveLength(1);
    expect(projectService.getProject(project.id).id).toBe(project.id);
  });

  it("preserves a successful cache when a retry fails", async () => {
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "original-video", "utf8");
    const project = projectService.createProject({ name: "Retry" });
    const [asset] = await mediaImportService.importFiles({
      projectId: project.id,
      filePaths: [sourcePath]
    });
    const cacheDir = projectService.getWorkspacePaths(project.projectPath).cacheDir;
    const audioPath = path.join(cacheDir, `${asset.id}.audio.wav`);
    const previewPath = path.join(cacheDir, `${asset.id}.preview.mp4`);
    fs.writeFileSync(audioPath, "valid-audio", "utf8");
    fs.writeFileSync(previewPath, "valid-preview", "utf8");
    const queue = new MediaTaskQueue();
    const ffmpeg = {
      probe: vi.fn().mockResolvedValue({ durationMs: 1_000, width: 640, height: 360 }),
      extractAudio: vi.fn(async (_inputPath: string, outputPath: string) => {
        fs.writeFileSync(outputPath, "new-audio", "utf8");
      }),
      generatePreview: vi.fn(async (_inputPath: string, outputPath: string) => {
        fs.writeFileSync(outputPath, "partial-preview", "utf8");
        throw new Error("retry failed");
      })
    } as unknown as FfmpegService;
    const service = new MediaTaskService(
      queue,
      ffmpeg,
      mediaImportService,
      projectService
    );

    const task = service.start({ projectId: project.id, assetId: asset.id, force: true });
    await waitFor(() => queue.list(project.id)[0]?.status === "failed");

    expect(queue.list(project.id)[0]?.id).toBe(task.id);
    expect(fs.readFileSync(audioPath, "utf8")).toBe("valid-audio");
    expect(fs.readFileSync(previewPath, "utf8")).toBe("valid-preview");
    expect(fs.readdirSync(cacheDir).sort()).toEqual([
      `${asset.id}.audio.wav`,
      `${asset.id}.preview.mp4`
    ]);
  });

  it("reuses a complete preview cache after restart without rerunning FFmpeg", async () => {
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "original-video", "utf8");
    const project = projectService.createProject({ name: "Resume" });
    const [asset] = await mediaImportService.importFiles({
      projectId: project.id,
      filePaths: [sourcePath]
    });
    const cacheDir = projectService.getWorkspacePaths(project.projectPath).cacheDir;
    fs.writeFileSync(path.join(cacheDir, `${asset.id}.audio.wav`), "valid-audio", "utf8");
    fs.writeFileSync(path.join(cacheDir, `${asset.id}.preview.mp4`), "valid-preview", "utf8");
    const queue = new MediaTaskQueue();
    const ffmpeg = {
      probe: vi.fn(),
      extractAudio: vi.fn(),
      generatePreview: vi.fn()
    } as unknown as FfmpegService;
    const service = new MediaTaskService(
      queue,
      ffmpeg,
      mediaImportService,
      projectService
    );

    service.start({ projectId: project.id, assetId: asset.id });
    await waitFor(() => queue.list(project.id)[0]?.status === "succeeded");

    expect(queue.list(project.id)[0]?.previewUrl).toBe(
      `vibcut-media://preview/${encodeURIComponent(asset.id)}`
    );
    expect(ffmpeg.probe).not.toHaveBeenCalled();
    expect(ffmpeg.extractAudio).not.toHaveBeenCalled();
    expect(ffmpeg.generatePreview).not.toHaveBeenCalled();
  });

  it("fails a stuck preview task after the hard timeout", async () => {
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "original-video", "utf8");
    const project = projectService.createProject({ name: "Timeout" });
    const [asset] = await mediaImportService.importFiles({
      projectId: project.id,
      filePaths: [sourcePath]
    });
    const queue = new MediaTaskQueue();
    const ffmpeg = {
      probe: vi.fn(
        (_inputPath: string, signal?: AbortSignal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener(
              "abort",
              () => reject(signal.reason),
              { once: true }
            );
          })
      )
    } as unknown as FfmpegService;
    const service = new MediaTaskService(
      queue,
      ffmpeg,
      mediaImportService,
      projectService,
      { timeoutMs: 5 }
    );

    service.start({ projectId: project.id, assetId: asset.id });
    await waitFor(() => queue.list(project.id)[0]?.status === "failed");

    expect(queue.list(project.id)[0]?.errorMessage).toBe("预览生成超时（3 分钟）");
    expect(mediaImportService.listProjectAssets(project.id)).toHaveLength(1);
  });
});

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let index = 0; index < 50; index += 1) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Condition was not met");
}
