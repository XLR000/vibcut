import type {
  TimelineClipSummary,
  TimelineSubtitleClipSummary
} from "./types";

type ClipRange = Pick<
  TimelineClipSummary,
  "sourceStartMs" | "sourceEndMs" | "outputStartMs" | "outputEndMs"
>;

export function outputToSourceMs(clips: ClipRange[], outputMs: number): number {
  if (clips.length === 0) return 0;
  const bounded = Math.max(0, outputMs);
  const clip = clips.find((item, index) =>
    bounded < item.outputEndMs || index === clips.length - 1
  ) ?? clips.at(-1)!;
  return Math.min(
    clip.sourceEndMs,
    clip.sourceStartMs + Math.max(0, bounded - clip.outputStartMs)
  );
}

export function nextPlayableSourceMs(
  clips: ClipRange[],
  sourceMs: number
): number | null {
  if (clips.length === 0) return null;
  const inside = clips.find(
    (clip) => sourceMs >= clip.sourceStartMs && sourceMs < clip.sourceEndMs
  );
  if (inside) return sourceMs;
  const next = clips.find((clip) => sourceMs < clip.sourceStartMs);
  return next?.sourceStartMs ?? null;
}

export function sourceToOutputMs(clips: ClipRange[], sourceMs: number): number {
  if (clips.length === 0) return 0;
  const inside = clips.find(
    (clip) => sourceMs >= clip.sourceStartMs && sourceMs <= clip.sourceEndMs
  );
  if (inside) {
    return inside.outputStartMs + sourceMs - inside.sourceStartMs;
  }
  const next = clips.find((clip) => sourceMs < clip.sourceStartMs);
  return next?.outputStartMs ?? clips.at(-1)!.outputEndMs;
}

export function snapOutputMs(
  valueMs: number,
  clips: ClipRange[],
  subtitles: TimelineSubtitleClipSummary[],
  thresholdMs = 150
): number {
  const points = new Set<number>();
  clips.forEach((clip) => {
    points.add(clip.outputStartMs);
    points.add(clip.outputEndMs);
  });
  subtitles.forEach((subtitle) => {
    points.add(subtitle.outputStartMs);
    points.add(subtitle.outputEndMs);
  });
  let result = valueMs;
  let distance = thresholdMs + 1;
  points.forEach((point) => {
    const candidateDistance = Math.abs(point - valueMs);
    if (candidateDistance <= thresholdMs && candidateDistance < distance) {
      result = point;
      distance = candidateDistance;
    }
  });
  return result;
}
