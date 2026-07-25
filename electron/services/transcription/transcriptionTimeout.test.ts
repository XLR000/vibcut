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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-transcription-timeout-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
});

afterEach(() => {
  database?.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("TranscriptionService timeout", () => {
  it("fails a provider that ignores cancellation after the hard timeout", async () => {
    const projects = new ProjectService({ appDataDir: tempDir, database });
    const media = new MediaImportService({
      database,
      projectService: projects,
      probeMedia: async () => ({ durationMs: 1_000, width: 320, height: 180 })
    });
    const project = projects.createProject();
    const sourcePath = path.join(tempDir, "source.mp4");
    fs.writeFileSync(sourcePath, "video", "utf8");
    const [asset] = await media.importFiles({
      projectId: project.id,
      filePaths: [sourcePath]
    });
    const cacheDir = projects.getWorkspacePaths(project.projectPath).cacheDir;
    fs.writeFileSync(path.join(cacheDir, `${asset.id}.audio.wav`), "audio", "utf8");
    const provider: TranscriptionProvider = {
      id: "stuck-local",
      mode: "local",
      transmittedData: [],
      transcribe: vi.fn(
        () =>
          new Promise<Awaited<ReturnType<TranscriptionProvider["transcribe"]>>>(
            () => undefined
          )
      )
    };
    const transcripts = new TranscriptService(database);
    const service = new TranscriptionService(
      new TranscriptionTaskQueue(),
      {} as FfmpegService,
      media,
      projects,
      transcripts,
      [provider],
      { timeoutMs: 5 }
    );

    service.start({
      projectId: project.id,
      mediaAssetId: asset.id,
      providerId: provider.id,
      cloudConsent: false
    });
    await waitFor(() => service.list(project.id)[0]?.status === "failed");

    expect(service.list(project.id)[0]?.errorMessage).toBe("转写超时（15 分钟）");
    expect(
      transcripts.getMediaTranscript({ projectId: project.id, mediaAssetId: asset.id })
    ).toBeNull();
  });
});

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let index = 0; index < 50; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Condition was not met");
}
