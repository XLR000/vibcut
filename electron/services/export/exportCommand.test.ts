import { describe, expect, it } from "vitest";
import type { TimelineClipSummary } from "../../../src/shared/timeline/types";
import { buildExportCommand, parseExportProgress } from "./exportCommand";

const clips: TimelineClipSummary[] = [
  {
    id: "clip-1",
    timelineId: "timeline-1",
    sourceAssetId: "asset-1",
    sourceStartMs: 1_000,
    sourceEndMs: 3_500,
    outputStartMs: 0,
    outputEndMs: 2_500,
    position: 0
  },
  {
    id: "clip-2",
    timelineId: "timeline-1",
    sourceAssetId: "asset-1",
    sourceStartMs: 5_000,
    sourceEndMs: 7_000,
    outputStartMs: 2_500,
    outputEndMs: 4_500,
    position: 1
  }
];

describe("buildExportCommand", () => {
  it("trims timeline clips, crops, scales, concatenates and encodes MP4", () => {
    const args = buildExportCommand({
      inputPath: "/media/source.mp4",
      outputPath: "/exports/result.tmp.mp4",
      clips,
      sourceWidth: 1920,
      sourceHeight: 1080,
      outputWidth: 1080,
      outputHeight: 1920,
      crop: { cropX: 0.5, cropY: 0.5, cropScale: 1 }
    });

    expect(args).toEqual(expect.arrayContaining([
      "-ss", "1.000", "-t", "2.500", "-i", "/media/source.mp4",
      "-ss", "5.000", "-t", "2.000",
      "-filter_complex",
      "-c:v", "libx264",
      "-c:a", "aac",
      "-pix_fmt", "yuv420p",
      "-progress", "pipe:1",
      "/exports/result.tmp.mp4"
    ]));
    const graph = args[args.indexOf("-filter_complex") + 1];
    expect(graph).toContain("crop=606:1080:656:0,scale=1080:1920");
    expect(graph).toContain("[0:v:0]");
    expect(graph).toContain("[1:a:0]");
    expect(graph).toContain("concat=n=2:v=1:a=1[vcat][acat]");
  });

  it("applies zoomed crop position and optional subtitles", () => {
    const args = buildExportCommand({
      inputPath: "/media/source.mp4",
      outputPath: "/exports/result.tmp.mp4",
      clips: [clips[0]],
      sourceWidth: 1920,
      sourceHeight: 1080,
      outputWidth: 1080,
      outputHeight: 1080,
      crop: { cropX: 1, cropY: 0, cropScale: 2 },
      subtitlePath: "/tmp/Vib Cut's captions.srt"
    });

    const graph = args[args.indexOf("-filter_complex") + 1];
    expect(graph).toContain("crop=540:540:1380:0,scale=1080:1080");
    expect(graph).toContain("subtitles=filename='/tmp/Vib Cut\\'s captions.srt'");
    expect(graph).toContain("[vout]");
  });

  it("rejects an empty or invalid timeline", () => {
    expect(() => buildExportCommand({
      inputPath: "/media/source.mp4",
      outputPath: "/exports/result.tmp.mp4",
      clips: [],
      sourceWidth: 1920,
      sourceHeight: 1080,
      outputWidth: 1920,
      outputHeight: 1080,
      crop: { cropX: 0.5, cropY: 0.5, cropScale: 1 }
    })).toThrow("时间线为空");

    expect(() => buildExportCommand({
      inputPath: "/media/source.mp4",
      outputPath: "/exports/result.tmp.mp4",
      clips: [{ ...clips[0], sourceEndMs: 900 }],
      sourceWidth: 1920,
      sourceHeight: 1080,
      outputWidth: 1920,
      outputHeight: 1080,
      crop: { cropX: 0.5, cropY: 0.5, cropScale: 1 }
    })).toThrow("片段时长无效");
  });
});

describe("parseExportProgress", () => {
  it("turns FFmpeg microseconds into capped progress and ETA after ten seconds", () => {
    expect(parseExportProgress("out_time_us=2500000", 10_000, 5_000)).toEqual({
      progress: 25,
      estimatedRemainingMs: null
    });
    expect(parseExportProgress("out_time_us=5000000", 10_000, 12_000)).toEqual({
      progress: 50,
      estimatedRemainingMs: 12_000
    });
    expect(parseExportProgress("out_time_us=12000000", 10_000, 20_000)?.progress).toBe(99);
  });

  it("ignores unrelated or invalid progress lines", () => {
    expect(parseExportProgress("frame=12", 10_000, 1_000)).toBeNull();
    expect(parseExportProgress("out_time_us=oops", 10_000, 1_000)).toBeNull();
  });
});
