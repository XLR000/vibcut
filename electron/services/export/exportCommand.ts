import type { CropSettingsSummary } from "../../../src/shared/aspect/types";
import type { TimelineClipSummary } from "../../../src/shared/timeline/types";

export interface BuildExportCommandInput {
  inputPath: string;
  outputPath: string;
  clips: TimelineClipSummary[];
  sourceWidth: number;
  sourceHeight: number;
  outputWidth: number;
  outputHeight: number;
  crop: Pick<CropSettingsSummary, "cropX" | "cropY" | "cropScale">;
  subtitlePath?: string;
}

export function buildExportCommand(input: BuildExportCommandInput): string[] {
  if (input.clips.length === 0) throw new Error("时间线为空，无法导出");
  const orderedClips = [...input.clips].sort((left, right) => left.position - right.position);
  orderedClips.forEach((clip) => {
    if (clip.sourceEndMs <= clip.sourceStartMs) throw new Error("时间线片段时长无效");
  });

  const crop = calculateCrop(input);
  const args = ["-hide_banner", "-nostdin"];
  orderedClips.forEach((clip) => {
    args.push(
      "-ss", formatSeconds(clip.sourceStartMs),
      "-t", formatSeconds(clip.sourceEndMs - clip.sourceStartMs),
      "-i", input.inputPath
    );
  });

  const filters = orderedClips.flatMap((_clip, index) => [
    `[${index}:v:0]setpts=PTS-STARTPTS,crop=${crop.width}:${crop.height}:${crop.x}:${crop.y},` +
      `scale=${input.outputWidth}:${input.outputHeight}:flags=lanczos,setsar=1[v${index}]`,
    `[${index}:a:0]asetpts=PTS-STARTPTS[a${index}]`
  ]);
  const concatInputs = orderedClips.map((_clip, index) => `[v${index}][a${index}]`).join("");
  filters.push(`${concatInputs}concat=n=${orderedClips.length}:v=1:a=1[vcat][acat]`);
  if (input.subtitlePath) {
    filters.push(`[vcat]subtitles=filename='${escapeFilterPath(input.subtitlePath)}'[vout]`);
  } else {
    filters.push("[vcat]null[vout]");
  }

  args.push(
    "-filter_complex", filters.join(";"),
    "-map", "[vout]",
    "-map", "[acat]",
    "-c:v", "libx264",
    "-preset", "fast",
    "-crf", "20",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", "192k",
    "-movflags", "+faststart",
    "-progress", "pipe:1",
    "-stats_period", "0.5",
    "-nostats",
    "-y",
    input.outputPath
  );
  return args;
}

export function parseExportProgress(
  line: string,
  durationMs: number,
  elapsedMs: number
): { progress: number; estimatedRemainingMs: number | null } | null {
  const match = /^(?:out_time_us|out_time_ms)=(\d+)$/.exec(line.trim());
  if (!match || durationMs <= 0) return null;
  const encodedMs = Number(match[1]) / 1_000;
  if (!Number.isFinite(encodedMs)) return null;
  const fraction = Math.min(0.99, Math.max(0, encodedMs / durationMs));
  const progress = Math.round(fraction * 100);
  const estimatedRemainingMs = elapsedMs >= 10_000 && fraction > 0
    ? Math.max(0, Math.round(elapsedMs * (1 - fraction) / fraction))
    : null;
  return { progress, estimatedRemainingMs };
}

function calculateCrop(input: BuildExportCommandInput): {
  width: number;
  height: number;
  x: number;
  y: number;
} {
  const targetRatio = input.outputWidth / input.outputHeight;
  const sourceRatio = input.sourceWidth / input.sourceHeight;
  const baseWidth = sourceRatio > targetRatio
    ? floorEven(input.sourceHeight * targetRatio)
    : floorEven(input.sourceWidth);
  const baseHeight = sourceRatio > targetRatio
    ? floorEven(input.sourceHeight)
    : floorEven(input.sourceWidth / targetRatio);
  const width = floorEven(baseWidth / input.crop.cropScale);
  const height = floorEven(baseHeight / input.crop.cropScale);
  const x = floorEvenCoordinate((input.sourceWidth - width) * input.crop.cropX);
  const y = floorEvenCoordinate((input.sourceHeight - height) * input.crop.cropY);
  return {
    width,
    height,
    x: Math.min(input.sourceWidth - width, x),
    y: Math.min(input.sourceHeight - height, y)
  };
}

function floorEven(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2);
}

function floorEvenCoordinate(value: number): number {
  return Math.max(0, Math.floor(value / 2) * 2);
}

function formatSeconds(milliseconds: number): string {
  return (milliseconds / 1_000).toFixed(3);
}

function escapeFilterPath(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll(":", "\\:").replaceAll("'", "\\'");
}
