import { describe, expect, it } from "vitest";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { TalkingHeadDetection } from "../skills/builtinTalkingHeadSkill";
import { mergeModelDetections, parseModelDetections } from "./modelDetectionParser";

describe("parseModelDetections", () => {
  it("raises semantic phrase removal to high risk", () => {
    const result = parseModelDetections(`模型建议：\n\`\`\`json
      {"detections":[{"startMs":1200,"endMs":2400,"action":"remove_phrase","reason":"重复解释上一句","riskLevel":"medium"}]}
    \`\`\``, transcript());

    expect(result).toEqual([expect.objectContaining({
      kind: "redundancy",
      startMs: 1_200,
      endMs: 2_400,
      text: "第一段内容",
      action: "remove_phrase",
      reason: "重复解释上一句",
      riskLevel: "high",
      selected: false,
      metadata: { source: "model" }
    })]);
  });

  it("drops invalid items while preserving valid model suggestions", () => {
    const result = parseModelDetections(JSON.stringify({
      detections: [
        { startMs: 1_200, endMs: 2_400, action: "remove_filler", reason: "语气词", riskLevel: "low" },
        { startMs: 0, endMs: 2_400, action: "remove_filler", reason: "越界", riskLevel: "low" },
        { startMs: 1_200, endMs: 2_400, action: "remove_redundancy", reason: "未知动作", riskLevel: "medium" },
        { startMs: 1_200, endMs: 2_400, action: "remove_filler", reason: "未知风险", riskLevel: "critical" },
        { startMs: 2_400, endMs: 1_200, action: "remove_filler", reason: "反向区间", riskLevel: "low" }
      ]
    }), transcript());

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ action: "remove_filler", riskLevel: "high", selected: false });
  });

  it("rejects top-level fields outside the model response contract", () => {
    expect(() => parseModelDetections(JSON.stringify({
      detections: [],
      unexpectedTopLevel: true
    }), transcript())).toThrow("模型未返回有效剪辑建议");
  });

  it("drops a detection item containing an unexpected field", () => {
    const result = parseModelDetections(JSON.stringify({
      detections: [{
        startMs: 1_200,
        endMs: 2_400,
        action: "remove_filler",
        reason: "语气词",
        riskLevel: "low",
        unexpected: true
      }]
    }), transcript());

    expect(result).toEqual([]);
  });

  it("drops detections outside the full transcript bounds", () => {
    const result = parseModelDetections(JSON.stringify({
      detections: [
        { startMs: 1_000, endMs: 1_200, action: "remove_pause", reason: "起点有效", riskLevel: "low" },
        { startMs: 4_800, endMs: 5_000, action: "remove_pause", reason: "终点有效", riskLevel: "low" },
        { startMs: 999, endMs: 1_200, action: "remove_pause", reason: "起点越界", riskLevel: "low" },
        { startMs: 4_800, endMs: 5_001, action: "remove_pause", reason: "终点越界", riskLevel: "low" }
      ]
    }), transcript());

    expect(result.map(({ startMs, endMs }) => [startMs, endMs])).toEqual([
      [1_000, 1_200],
      [4_800, 5_000]
    ]);
  });

  it("raises numeric content to high risk and leaves it unselected", () => {
    const result = parseModelDetections(JSON.stringify({
      detections: [{
        startMs: 2_600,
        endMs: 4_200,
        action: "remove_repetition",
        reason: "重复",
        riskLevel: "low"
      }]
    }), transcript());

    expect(result).toEqual([expect.objectContaining({
      text: "2026 年有 3 个重点",
      riskLevel: "high",
      selected: false
    })]);
  });

  it("raises named-entity and factual semantic removal to high risk", () => {
    const result = parseModelDetections(JSON.stringify({
      detections: [{
        startMs: 1_000,
        endMs: 2_500,
        action: "remove_phrase",
        reason: "可以更短",
        riskLevel: "low"
      }]
    }), transcriptWithText("OpenAI CEO Sam Altman 宣布新政策"));

    expect(result).toEqual([expect.objectContaining({
      text: "OpenAI CEO Sam Altman 宣布新政策",
      riskLevel: "high",
      selected: false
    })]);
  });

  it("raises factual content mislabeled as a medium-risk filler to high", () => {
    const result = parseModelDetections(JSON.stringify({
      detections: [{
        startMs: 1_000,
        endMs: 2_500,
        action: "remove_filler",
        reason: "模型误标",
        riskLevel: "medium"
      }]
    }), transcriptWithText("OpenAI CEO Sam Altman 宣布新政策"));

    expect(result).toEqual([expect.objectContaining({
      riskLevel: "high",
      selected: false
    })]);
  });

  it("raises named-entity content mislabeled as a low-risk pause to high", () => {
    const result = parseModelDetections(JSON.stringify({
      detections: [{
        startMs: 1_000,
        endMs: 2_500,
        action: "remove_pause",
        reason: "停顿",
        riskLevel: "low"
      }]
    }), transcriptWithText("OpenAI CEO Sam Altman 宣布新政策"));

    expect(result).toEqual([expect.objectContaining({
      riskLevel: "high",
      selected: false
    })]);
  });

  it("keeps explicit silence text at low risk", () => {
    const result = parseModelDetections(JSON.stringify({
      detections: [{
        startMs: 1_000,
        endMs: 2_500,
        action: "remove_pause",
        reason: "明确停顿",
        riskLevel: "low"
      }]
    }), transcriptWithText("停顿"));

    expect(result).toEqual([expect.objectContaining({
      riskLevel: "low",
      selected: true
    })]);
  });

  it.each(["嗯", "呃", "那个"])("keeps explicit filler %s at low risk", (text) => {
    const result = parseModelDetections(JSON.stringify({
      detections: [{
        startMs: 1_000,
        endMs: 2_500,
        action: "remove_filler",
        reason: "明确语气词",
        riskLevel: "low"
      }]
    }), transcriptWithText(text));

    expect(result).toEqual([expect.objectContaining({
      text,
      riskLevel: "low",
      selected: true
    })]);
  });

  it("rejects a fully unparseable model response with a stable message", () => {
    expect(() => parseModelDetections("not JSON", transcript())).toThrow("模型未返回有效剪辑建议");
    expect(() => parseModelDetections(JSON.stringify({ items: [] }), transcript()))
      .toThrow("模型未返回有效剪辑建议");
  });
});

describe("mergeModelDetections", () => {
  it("merges highly overlapping local and model detections at the higher risk", () => {
    const local = detection({
      startMs: 1_200,
      endMs: 2_400,
      text: "嗯",
      action: "remove_filler",
      riskLevel: "low",
      selected: true
    });
    const model = detection({
      startMs: 1_250,
      endMs: 2_350,
      text: "第一段内容",
      action: "remove_phrase",
      riskLevel: "high",
      selected: false
    });

    const result = mergeModelDetections([local], [model]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      startMs: 1_250,
      endMs: 2_350,
      riskLevel: "high",
      selected: false
    });
  });

  it("preserves suggestions that do not highly overlap", () => {
    const result = mergeModelDetections([
      detection({ startMs: 1_000, endMs: 1_300, action: "remove_filler", riskLevel: "low" })
    ], [
      detection({ startMs: 3_000, endMs: 3_300, action: "remove_phrase", riskLevel: "medium" })
    ]);

    expect(result).toHaveLength(2);
    expect(result.map((item) => item.startMs)).toEqual([1_000, 3_000]);
  });
});

function transcript(): TranscriptSummary {
  return {
    id: "transcript-1",
    projectId: "project-1",
    mediaAssetId: "media-1",
    sourceAssetId: null,
    language: "zh",
    confidence: 0.98,
    createdAt: 1,
    updatedAt: 1,
    segments: [
      {
        id: "segment-1",
        transcriptId: "transcript-1",
        startMs: 1_000,
        endMs: 2_500,
        text: "第一段内容",
        confidence: 0.98,
        position: 0
      },
      {
        id: "segment-2",
        transcriptId: "transcript-1",
        startMs: 2_500,
        endMs: 5_000,
        text: "2026 年有 3 个重点",
        confidence: 0.98,
        position: 1
      }
    ]
  };
}

function transcriptWithText(text: string): TranscriptSummary {
  const value = transcript();
  return {
    ...value,
    segments: [{ ...value.segments[0], text }]
  };
}

function detection(input: Pick<TalkingHeadDetection,
  "startMs" | "endMs" | "action" | "riskLevel"
> & Partial<Pick<TalkingHeadDetection, "text" | "selected">>): TalkingHeadDetection {
  return {
    kind: input.action === "remove_filler" ? "filler" : "redundancy",
    startMs: input.startMs,
    endMs: input.endMs,
    text: input.text ?? "clip",
    confidence: 0.8,
    metadata: { source: "test" },
    action: input.action,
    reason: "test",
    riskLevel: input.riskLevel,
    selected: input.selected ?? input.riskLevel === "low"
  };
}
