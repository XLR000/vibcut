import { z } from "zod";
import type { TimelineClipSummary, TimelineSubtitleClipSummary } from "../../src/shared/timeline/types";
import type { TranscriptSummary } from "../../src/shared/transcripts/types";
import type { SubtitleCueSummary } from "../../src/shared/subtitles/types";

const clipSchema = z.object({
  id: z.string().min(1),
  timelineId: z.string().min(1),
  sourceAssetId: z.string().min(1),
  sourceStartMs: z.number().int().nonnegative(),
  sourceEndMs: z.number().int().positive(),
  outputStartMs: z.number().int().nonnegative(),
  outputEndMs: z.number().int().nonnegative(),
  position: z.number().int().nonnegative()
});

const snapshotSchema = z.object({ clips: z.array(clipSchema) });

export function parseTimelineSnapshot(snapshotJson: string): TimelineClipSummary[] {
  return snapshotSchema.parse(JSON.parse(snapshotJson)).clips;
}

export function serializeTimelineSnapshot(clips: TimelineClipSummary[]): string {
  return JSON.stringify({ clips });
}

export function reflowTimelineClips(clips: TimelineClipSummary[]): TimelineClipSummary[] {
  let outputCursor = 0;
  return clips.map((clip, position) => {
    const duration = clip.sourceEndMs - clip.sourceStartMs;
    const next = {
      ...clip,
      outputStartMs: outputCursor,
      outputEndMs: outputCursor + duration,
      position
    };
    outputCursor += duration;
    return next;
  });
}

export function projectSubtitleClips(
  clips: TimelineClipSummary[],
  transcript: TranscriptSummary | null
): TimelineSubtitleClipSummary[] {
  if (!transcript) return [];
  return clips.flatMap((clip) =>
    transcript.segments.flatMap((segment) => {
      const sourceStartMs = Math.max(clip.sourceStartMs, segment.startMs);
      const sourceEndMs = Math.min(clip.sourceEndMs, segment.endMs);
      if (sourceEndMs <= sourceStartMs) return [];
      return [{
        id: `${segment.id}:${clip.id}`,
        transcriptSegmentId: segment.id,
        text: segment.text,
        sourceStartMs,
        sourceEndMs,
        outputStartMs: clip.outputStartMs + sourceStartMs - clip.sourceStartMs,
        outputEndMs: clip.outputStartMs + sourceEndMs - clip.sourceStartMs
      }];
    })
  ).sort((left, right) => left.outputStartMs - right.outputStartMs);
}

export function projectSubtitleCues(
  clips: TimelineClipSummary[],
  cues: SubtitleCueSummary[]
): TimelineSubtitleClipSummary[] {
  return clips.flatMap((clip) =>
    cues.filter((cue) => !cue.hidden).flatMap((cue) => {
      const sourceStartMs = Math.max(clip.sourceStartMs, cue.startMs);
      const sourceEndMs = Math.min(clip.sourceEndMs, cue.endMs);
      if (sourceEndMs <= sourceStartMs) return [];
      return [{
        id: `${cue.id}:${clip.id}`,
        transcriptSegmentId: cue.transcriptSegmentId,
        text: cue.text,
        sourceStartMs,
        sourceEndMs,
        outputStartMs: clip.outputStartMs + sourceStartMs - clip.sourceStartMs,
        outputEndMs: clip.outputStartMs + sourceEndMs - clip.sourceStartMs
      }];
    })
  ).sort((left, right) => left.outputStartMs - right.outputStartMs);
}
