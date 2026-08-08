import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import ffprobeInstaller from "@ffprobe-installer/ffprobe";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FfmpegExportRenderer } from "./exportRenderer";

let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-export-renderer-"));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("FfmpegExportRenderer", () => {
  it("renders timeline cuts with audio, crop, scale and burned subtitles", async () => {
    const sourcePath = path.join(tempDir, "source.mp4");
    const outputPath = path.join(tempDir, "output.mp4");
    const subtitlePath = path.join(tempDir, "captions.srt");
    const fixture = spawnSync(ffmpegInstaller.path, [
      "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=2",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", sourcePath
    ], { encoding: "utf8" });
    expect(fixture.status, fixture.stderr).toBe(0);
    fs.writeFileSync(subtitlePath, "1\n00:00:00,000 --> 00:00:01,000\nVibCut subtitle\n", "utf8");
    const onProgress = vi.fn();

    await new FfmpegExportRenderer().render({
      inputPath: sourcePath,
      outputPath,
      clips: [
        {
          id: "clip-1", timelineId: "timeline-1", sourceAssetId: "asset-1",
          sourceStartMs: 0, sourceEndMs: 700, outputStartMs: 0, outputEndMs: 700, position: 0
        },
        {
          id: "clip-2", timelineId: "timeline-1", sourceAssetId: "asset-1",
          sourceStartMs: 1_000, sourceEndMs: 1_700, outputStartMs: 700, outputEndMs: 1_400, position: 1
        }
      ],
      sourceWidth: 640,
      sourceHeight: 360,
      outputWidth: 360,
      outputHeight: 640,
      crop: { cropX: 0.5, cropY: 0.5, cropScale: 1 },
      subtitlePath,
      durationMs: 1_400,
      signal: new AbortController().signal,
      onProgress
    });

    const probe = spawnSync(ffprobeInstaller.path, [
      "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration",
      "-of", "json", outputPath
    ], { encoding: "utf8" });
    expect(probe.status, probe.stderr).toBe(0);
    const metadata = JSON.parse(probe.stdout) as {
      streams: Array<{ codec_type: string; codec_name: string; width?: number; height?: number }>;
      format: { duration: string };
    };
    expect(metadata.streams).toEqual(expect.arrayContaining([
      expect.objectContaining({ codec_type: "video", codec_name: "h264", width: 360, height: 640 }),
      expect.objectContaining({ codec_type: "audio", codec_name: "aac" })
    ]));
    expect(Number(metadata.format.duration)).toBeGreaterThan(1.2);
    expect(Number(metadata.format.duration)).toBeLessThan(1.7);
    expect(onProgress).toHaveBeenCalled();
  }, 20_000);
});
