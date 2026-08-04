import { describe, expect, it } from "vitest";
import type { TranscriptSegmentSummary } from "../../../src/shared/transcripts/types";
import { analyzeTalkingHead } from "./builtinTalkingHeadSkill";

describe("analyzeTalkingHead", () => {
  it("selects a clear pause as a low-risk suggestion", () => {
    const result = analyzeTalkingHead({
      instruction: "整理成口播成片",
      segments: [segment("a", 0, 1_000, "第一句"), segment("b", 2_000, 3_000, "第二句")]
    });

    expect(result).toContainEqual(expect.objectContaining({
      kind: "pause",
      startMs: 1_000,
      endMs: 2_000,
      riskLevel: "low",
      selected: true
    }));
  });

  it("uses a tighter pause threshold when the instruction asks for faster pacing", () => {
    const segments = [segment("a", 0, 1_000, "第一句"), segment("b", 1_600, 2_500, "第二句")];

    expect(analyzeTalkingHead({ instruction: "自然一点", segments })).toHaveLength(0);
    expect(analyzeTalkingHead({ instruction: "节奏紧一点", segments }))
      .toContainEqual(expect.objectContaining({ kind: "pause", startMs: 1_000 }));
  });

  it("keeps repeated factual content high-risk and unselected", () => {
    const text = "今年有 3 个关键结论";
    const result = analyzeTalkingHead({
      instruction: "去重复",
      segments: [segment("a", 0, 1_000, text), segment("b", 1_100, 2_100, text)]
    });

    expect(result).toContainEqual(expect.objectContaining({
      kind: "repetition",
      text,
      riskLevel: "high",
      selected: false
    }));
  });

  it("selects isolated filler words without selecting opinion phrases", () => {
    const result = analyzeTalkingHead({
      instruction: "去语气词",
      segments: [segment("a", 0, 4_000, "嗯，我觉得这个例子必须保留。")]
    });

    expect(result).toContainEqual(expect.objectContaining({
      kind: "filler",
      text: "嗯",
      riskLevel: "low",
      selected: true
    }));
    expect(result).toContainEqual(expect.objectContaining({
      kind: "redundancy",
      text: "我觉得",
      riskLevel: "high",
      selected: false
    }));
  });

  it("detects an immediately repeated phrase", () => {
    const result = analyzeTalkingHead({
      instruction: "去重复",
      segments: [segment("a", 0, 2_000, "我们我们现在开始")]
    });

    expect(result).toContainEqual(expect.objectContaining({
      kind: "repetition",
      text: "我们",
      action: "remove_repetition",
      selected: true
    }));
  });
});

function segment(
  id: string,
  startMs: number,
  endMs: number,
  text: string
): TranscriptSegmentSummary {
  return {
    id,
    transcriptId: "transcript-1",
    startMs,
    endMs,
    text,
    confidence: 0.9,
    position: 0
  };
}
