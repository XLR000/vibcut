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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-transcription-safety-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("TranscriptionService safety", () => {
  it("does not persist provider output after cancellation", async () => {
    const { asset, media, project, projects } = await createVideoFixture();
    const cacheDir = projects.getWorkspacePaths(project.projectPath).cacheDir;
    fs.writeFileSync(path.join(cacheDir, `${asset.id}.audio.wav`), "audio", "utf8");
    let finishProvider: (
      value: Awaited<ReturnType<TranscriptionProvider["transcribe"]>>
    ) => void = () => undefined;
    const provider: TranscriptionProvider = {
      id: "slow-local",
      mode: "local",
      transmittedData: [],
      transcribe: vi.fn(
        () =>
          new Promise<Awaited<ReturnType<TranscriptionProvider["transcribe"]>>>(
            (resolve) => {
              finishProvider = resolve;
            }
          )
      )
    };
    const queue = new TranscriptionTaskQueue();
    const transcripts = new TranscriptService(database);
    const service = new TranscriptionService(
      queue,
      {} as FfmpegService,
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
    await waitFor(() => service.list(project.id)[0]?.status === "running");

    service.cancel(task.id);
    finishProvider({
      language: "zh",
      segments: [{ startMs: 0, endMs: 500, text: "不应保存", confidence: null }]
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(service.list(project.id)[0]?.status).toBe("cancelled");
    expect(
      transcripts.getMediaTranscript({ projectId: project.id, mediaAssetId: asset.id })
    ).toBeNull();
  });

  it("rejects a duplicate active task for the same media asset", async () => {
    const { asset, media, project, projects } = await createVideoFixture();
    const cacheDir = projects.getWorkspacePaths(project.projectPath).cacheDir;
    fs.writeFileSync(path.join(cacheDir, `${asset.id}.audio.wav`), "audio", "utf8");
    const provider: TranscriptionProvider = {
      id: "slow-local",
      mode: "local",
      transmittedData: [],
      transcribe: vi.fn(
        () =>
          new Promise<Awaited<ReturnType<TranscriptionProvider["transcribe"]>>>(
            () => undefined
          )
      )
    };
    const service = new TranscriptionService(
      new TranscriptionTaskQueue(),
      {} as FfmpegService,
      media,
      projects,
      new TranscriptService(database),
      [provider]
    );
    const input = {
      projectId: project.id,
      mediaAssetId: asset.id,
      providerId: provider.id,
      cloudConsent: false
    };

    service.start(input);

    expect(() => service.start(input)).toThrow("该素材已有转写任务正在运行");
  });

  it("does not call a cloud provider when cloud AI is disabled", async () => {
    const { asset, media, project, projects } = await createVideoFixture(false);
    const provider: TranscriptionProvider = {
      id: "cloud-test",
      mode: "cloud",
      transmittedData: ["audio"],
      transcribe: vi.fn()
    };
    const service = new TranscriptionService(
      new TranscriptionTaskQueue(),
      {} as FfmpegService,
      media,
      projects,
      new TranscriptService(database),
      [provider]
    );

    expect(() =>
      service.start({
        projectId: project.id,
        mediaAssetId: asset.id,
        providerId: provider.id,
        cloudConsent: true
      })
    ).toThrow("当前项目已关闭云 AI，未发送音频");
    expect(provider.transcribe).not.toHaveBeenCalled();
  });
});

async function createVideoFixture(cloudAiEnabled = true) {
  const projects = new ProjectService({ appDataDir: tempDir, database });
  const media = new MediaImportService({
    database,
    projectService: projects,
    probeMedia: async () => ({ durationMs: 1_000, width: 320, height: 180 })
  });
  const project = projects.createProject({ settings: { cloudAiEnabled } });
  const sourcePath = path.join(tempDir, "source.mp4");
  fs.writeFileSync(sourcePath, "video", "utf8");
  const [asset] = await media.importFiles({
    projectId: project.id,
    filePaths: [sourcePath]
  });
  return { asset, media, project, projects };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let index = 0; index < 50; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Condition was not met");
}
