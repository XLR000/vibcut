import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FfmpegService } from "./ffmpegService";

let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-ffmpeg-"));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("FfmpegService", () => {
  it("probes, extracts audio, and creates a playable preview", async () => {
    const sourcePath = path.join(tempDir, "source.mp4");
    const audioPath = path.join(tempDir, "audio.wav");
    const previewPath = path.join(tempDir, "preview.mp4");
    const fixture = spawnSync(
      ffmpegInstaller.path,
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=320x180:d=0.5",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=1000:duration=0.5",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-shortest",
        sourcePath
      ],
      { encoding: "utf8" }
    );
    expect(fixture.status, fixture.stderr).toBe(0);
    const service = new FfmpegService();

    const metadata = await service.probe(sourcePath);
    await service.extractAudio(sourcePath, audioPath);
    await service.generatePreview(sourcePath, previewPath);
    const previewMetadata = await service.probe(previewPath);

    expect(metadata.durationMs).toBeGreaterThan(0);
    expect(metadata.width).toBe(320);
    expect(metadata.height).toBe(180);
    expect(fs.statSync(audioPath).size).toBeGreaterThan(0);
    expect(fs.statSync(previewPath).size).toBeGreaterThan(0);
    expect(previewMetadata.durationMs).toBeGreaterThan(0);
    expect(previewMetadata.width).toBe(320);
    expect(previewMetadata.height).toBe(180);
  });

  it("terminates a real FFmpeg child process when cancelled", async () => {
    const sourcePath = path.join(tempDir, "source.mp4");
    const previewPath = path.join(tempDir, "cancelled-preview.mp4");
    const fixture = spawnSync(
      ffmpegInstaller.path,
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=1280x720:rate=30:duration=5",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        sourcePath
      ],
      { encoding: "utf8" }
    );
    expect(fixture.status, fixture.stderr).toBe(0);
    const service = new FfmpegService();
    const controller = new AbortController();

    const operation = service.generatePreview(sourcePath, previewPath, controller.signal);
    controller.abort();

    await expect(operation).rejects.toThrow("媒体任务已取消");
  });
});
