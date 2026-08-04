import { describe, expect, it } from "vitest";
import {
  nextPlayableSourceMs,
  outputToSourceMs,
  snapOutputMs,
  sourceToOutputMs
} from "./mapping";

const clips = [
  {
    sourceStartMs: 0,
    sourceEndMs: 2_000,
    outputStartMs: 0,
    outputEndMs: 2_000
  },
  {
    sourceStartMs: 4_000,
    sourceEndMs: 6_000,
    outputStartMs: 2_000,
    outputEndMs: 4_000
  }
];

describe("timeline mapping", () => {
  it("maps a cut point to the next retained clip", () => {
    expect(outputToSourceMs(clips, 2_000)).toBe(4_000);
    expect(sourceToOutputMs(clips, 4_500)).toBe(2_500);
    expect(nextPlayableSourceMs(clips, 2_300)).toBe(4_000);
    expect(nextPlayableSourceMs(clips, 6_000)).toBeNull();
  });

  it("snaps to clip and subtitle boundaries inside the threshold", () => {
    expect(snapOutputMs(1_930, clips, [{
      id: "subtitle-1",
      transcriptSegmentId: "segment-1",
      text: "字幕",
      sourceStartMs: 1_000,
      sourceEndMs: 1_500,
      outputStartMs: 1_000,
      outputEndMs: 1_500
    }], 100)).toBe(2_000);
    expect(snapOutputMs(1_700, clips, [], 100)).toBe(1_700);
  });
});
