import { randomUUID } from "node:crypto";
import type { ClipSuggestionSummary } from "../../src/shared/agent/types";
import type { TimelineClipSummary } from "../../src/shared/timeline/types";

interface RemovalRange {
  startMs: number;
  endMs: number;
}

export class EditDecisionService {
  constructor(private readonly idFactory: () => string = randomUUID) {}

  createClips(input: {
    timelineId: string;
    sourceAssetId: string;
    durationMs: number;
    suggestions: ClipSuggestionSummary[];
  }): TimelineClipSummary[] {
    if (input.durationMs <= 0) throw new Error("视频时长无效，无法生成时间线");
    const removals = mergeRanges(
      input.suggestions.map((suggestion) => ({
        startMs: clamp(suggestion.startMs, 0, input.durationMs),
        endMs: clamp(suggestion.endMs, 0, input.durationMs)
      }))
    );
    const retained: RemovalRange[] = [];
    let cursor = 0;
    for (const removal of removals) {
      if (removal.startMs > cursor) retained.push({ startMs: cursor, endMs: removal.startMs });
      cursor = Math.max(cursor, removal.endMs);
    }
    if (cursor < input.durationMs) retained.push({ startMs: cursor, endMs: input.durationMs });

    let outputCursor = 0;
    return retained.map((range, position) => {
      const duration = range.endMs - range.startMs;
      const clip: TimelineClipSummary = {
        id: this.idFactory(),
        timelineId: input.timelineId,
        sourceAssetId: input.sourceAssetId,
        sourceStartMs: range.startMs,
        sourceEndMs: range.endMs,
        outputStartMs: outputCursor,
        outputEndMs: outputCursor + duration,
        position
      };
      outputCursor += duration;
      return clip;
    });
  }
}

function mergeRanges(ranges: RemovalRange[]): RemovalRange[] {
  const sorted = ranges
    .filter((range) => range.endMs > range.startMs)
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
  const merged: RemovalRange[] = [];
  for (const range of sorted) {
    const previous = merged.at(-1);
    if (!previous || range.startMs > previous.endMs) {
      merged.push({ ...range });
    } else {
      previous.endMs = Math.max(previous.endMs, range.endMs);
    }
  }
  return merged;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
