import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import type { FfmpegService } from "../ffmpegService";
import { MediaImportService } from "../mediaImportService";
import { ProjectService } from "../projectService";
import { TranscriptService } from "../transcriptService";
import type { TranscriptionProvider } from "./transcriptionProvider";
import { TranscriptionService } from "./transcriptionService";
import { TranscriptionTaskQueue } from "./transcriptionTaskQueue";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-transcription-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
});

afterEach(() => {
  database?.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("TranscriptionService", () => {
  it("extracts audio, runs the provider, and stores timestamped segments", async () => {
    let index = 0;
    const projects = new ProjectService({
      appDataDir: tempDir,
      database,
      idFactory: () => `project-${++index}`
    });
    const media = new MediaImportService({
      database,
      projectService: projects,
      idFactory: () => `asset-${++index}`,
      probeMedia: async () => ({ durationMs: 5_000, width: 640, height: 360 })
    });
    const project = projects.createProject({ name: "Transcribe" });
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "video", "utf8");
    const [asset] = await media.importFiles({
      projectId: project.id,
      filePaths: [sourcePath]
    });
    const ffmpeg = {
      extractAudio: vi.fn(async (_input: string, output: string) => {
        fs.writeFileSync(output, "audio", "utf8");
      })
    } as unknown as FfmpegService;
    const provider: TranscriptionProvider = {
      id: "test-local",
      mode: "local",
      transmittedData: [],
      transcribe: vi.fn().mockResolvedValue({
        language: "zh",
        segments: [
          { startMs: 0, endMs: 1_000, text: "你好", confidence: 0.9 },
          { startMs: 4_500, endMs: 5_500, text: "世界", confidence: 0.8 }
        ]
      })
    };
    const queue = new TranscriptionTaskQueue();
    const transcripts = new TranscriptService(
      database,
      () => 10,
      () => `transcript-${++index}`
    );
    const service = new TranscriptionService(
      queue,
      ffmpeg,
      media,
      projects,
      transcripts,
      [provider]
    );

    const task = service.start({
      projectId: project.id,
      mediaAssetId: asset.id,
      providerId: provider.id,
      cloudConsent: false
    });
    await waitFor(() => service.list(project.id)[0]?.status === "succeeded");

    expect(service.list(project.id)[0]?.id).toBe(task.id);
    const transcript = transcripts.getMediaTranscript({
      projectId: project.id,
      mediaAssetId: asset.id
    });
    expect(transcript?.segments.map((item) => item.text)).toEqual(["你好", "世界"]);
    expect(transcript?.segments[1].endMs).toBe(5_000);
    expect(provider.transcribe).toHaveBeenCalledWith(
      expect.objectContaining({ cloudConsent: false }),
      expect.any(AbortSignal)
    );
  });

  it("keeps provider failure visible for retry", async () => {
    const queue = new TranscriptionTaskQueue();
    const provider: TranscriptionProvider = {
      id: "missing-local",
      mode: "local",
      transmittedData: [],
      transcribe: vi.fn().mockRejectedValue(new Error("本地引擎未安装"))
    };
    const projects = new ProjectService({ appDataDir: tempDir, database });
    const media = new MediaImportService({
      database,
      projectService: projects,
      probeMedia: async () => ({ durationMs: 1_000, width: 320, height: 180 })
    });
    const project = projects.createProject();
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "video", "utf8");
    const [asset] = await media.importFiles({ projectId: project.id, filePaths: [sourcePath] });
    const cacheDir = projects.getWorkspacePaths(project.projectPath).cacheDir;
    fs.writeFileSync(path.join(cacheDir, `${asset.id}.audio.wav`), "audio", "utf8");
    const service = new TranscriptionService(
      queue,
      {} as FfmpegService,
      media,
      projects,
      new TranscriptService(database),
      [provider]
    );

    service.start({
      projectId: project.id,
      mediaAssetId: asset.id,
      providerId: provider.id,
      cloudConsent: false
    });
    await waitFor(() => service.list(project.id)[0]?.status === "failed");

    expect(service.list(project.id)[0]?.errorMessage).toBe("本地引擎未安装");
    expect(media.getAsset({ projectId: project.id, assetId: asset.id }).id).toBe(asset.id);
  });

  it("cleans a partial audio file when transcription is cancelled", async () => {
    const projects = new ProjectService({ appDataDir: tempDir, database });
    const media = new MediaImportService({
      database,
      projectService: projects,
      probeMedia: async () => ({ durationMs: 1_000, width: 320, height: 180 })
    });
    const project = projects.createProject();
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "video", "utf8");
    const [asset] = await media.importFiles({ projectId: project.id, filePaths: [sourcePath] });
    let extractionStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      extractionStarted = resolve;
    });
    const ffmpeg = {
      extractAudio: vi.fn(async (_input: string, output: string, signal?: AbortSignal) => {
        fs.writeFileSync(output, "partial", "utf8");
        extractionStarted();
        await new Promise<void>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      })
    } as unknown as FfmpegService;
    const provider: TranscriptionProvider = {
      id: "local",
      mode: "local",
      transmittedData: [],
      transcribe: vi.fn()
    };
    const queue = new TranscriptionTaskQueue();
    const service = new TranscriptionService(
      queue,
      ffmpeg,
      media,
      projects,
      new TranscriptService(database),
      [provider]
    );

    const task = service.start({
      projectId: project.id,
      mediaAssetId: asset.id,
      providerId: provider.id,
      cloudConsent: false
    });
    await started;
    service.cancel(task.id);
    await waitFor(() => service.list(project.id)[0]?.status === "cancelled");
    const cacheDir = projects.getWorkspacePaths(project.projectPath).cacheDir;
    await waitFor(() => fs.readdirSync(cacheDir).length === 0);
    expect(fs.readdirSync(cacheDir)).toEqual([]);
    expect(fs.readFileSync(sourcePath, "utf8")).toBe("video");
  });

});

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let index = 0; index < 50; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Condition was not met");
}
