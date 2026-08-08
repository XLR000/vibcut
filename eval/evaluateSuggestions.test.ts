import { describe, expect, it } from "vitest";
import { evaluateFixture, parseEvaluationFixture } from "./evaluateSuggestions";

describe("evaluateFixture", () => {
  it("measures unique selected overlap with valid content", () => {
    const result = evaluateFixture({
      schemaVersion: 1,
      id: "overlap",
      durationMs: 12_000,
      annotations: [
        { startMs: 0, endMs: 10_000, label: "keep" },
        { startMs: 10_000, endMs: 12_000, label: "remove" }
      ],
      suggestions: [
        { startMs: 9_600, endMs: 10_500, riskLevel: "low", expectedRiskLevel: "low", selected: true },
        { startMs: 9_800, endMs: 10_700, riskLevel: "low", expectedRiskLevel: "low", selected: true }
      ],
      captionSyncToleranceMs: 100,
      captionChecks: [{
        text: "字幕",
        actual: { startMs: 100, endMs: 900 },
        expected: { startMs: 100, endMs: 900 }
      }]
    });

    expect(result).toEqual({
      fixtureId: "overlap",
      validContentDurationMs: 10_000,
      falseDeletedValidDurationMs: 400,
      falseDeletionRate: 0.04,
      lowRiskClassificationAccuracy: 1,
      captionSyncAccuracy: 1,
      captionMaxBoundaryErrorMs: 0,
      highRiskAutoSelected: 0,
      passed: true
    });
  });

  it("fails when false deletion exceeds five percent", () => {
    const result = evaluateFixture({
      schemaVersion: 1,
      id: "false-deletion",
      durationMs: 10_000,
      annotations: [{ startMs: 0, endMs: 10_000, label: "keep" }],
      suggestions: [{ startMs: 0, endMs: 600, riskLevel: "low", expectedRiskLevel: "low", selected: true }],
      captionSyncToleranceMs: 100,
      captionChecks: [{
        actual: { startMs: 0, endMs: 1_000 },
        expected: { startMs: 0, endMs: 1_000 }
      }]
    });

    expect(result.falseDeletionRate).toBe(0.06);
    expect(result.highRiskAutoSelected).toBe(0);
    expect(result.passed).toBe(false);
  });

  it("fails when a high-risk suggestion is automatically selected", () => {
    const result = evaluateFixture({
      schemaVersion: 1,
      id: "high-risk-selection",
      durationMs: 10_000,
      annotations: [
        { startMs: 0, endMs: 9_000, label: "keep" },
        { startMs: 9_000, endMs: 10_000, label: "remove" }
      ],
      suggestions: [{
        startMs: 9_000,
        endMs: 9_200,
        riskLevel: "high",
        expectedRiskLevel: "high",
        selected: true
      }],
      captionSyncToleranceMs: 100,
      captionChecks: [{
        actual: { startMs: 0, endMs: 1_000 },
        expected: { startMs: 0, endMs: 1_000 }
      }]
    });

    expect(result.falseDeletionRate).toBe(0);
    expect(result.highRiskAutoSelected).toBe(1);
    expect(result.passed).toBe(false);
  });

  it("measures low-risk classification and caption synchronization", () => {
    const result = evaluateFixture({
      schemaVersion: 1,
      id: "quality-metrics",
      durationMs: 3_000,
      annotations: [{ startMs: 0, endMs: 3_000, label: "keep" }],
      suggestions: [
        { startMs: 0, endMs: 200, riskLevel: "low", expectedRiskLevel: "medium", selected: false },
        { startMs: 500, endMs: 700, riskLevel: "high", expectedRiskLevel: "high", selected: false }
      ],
      captionSyncToleranceMs: 100,
      captionChecks: [
        { actual: { startMs: 50, endMs: 950 }, expected: { startMs: 0, endMs: 1_000 } },
        { actual: { startMs: 1_200, endMs: 2_200 }, expected: { startMs: 1_000, endMs: 2_000 } }
      ]
    });

    expect(result.lowRiskClassificationAccuracy).toBe(0.5);
    expect(result.captionSyncAccuracy).toBe(0.5);
    expect(result.captionMaxBoundaryErrorMs).toBe(200);
  });
});

describe("parseEvaluationFixture", () => {
  it("rejects overlapping annotations", () => {
    expect(() => parseEvaluationFixture({
      schemaVersion: 1,
      id: "overlapping-annotations",
      durationMs: 1_000,
      annotations: [
        { startMs: 0, endMs: 700, label: "keep" },
        { startMs: 600, endMs: 900, label: "remove" }
      ],
      suggestions: [{ startMs: 900, endMs: 1_000, riskLevel: "low", expectedRiskLevel: "low", selected: true }],
      captionSyncToleranceMs: 100,
      captionChecks: [{ actual: { startMs: 0, endMs: 100 }, expected: { startMs: 0, endMs: 100 } }]
    })).toThrow("标注时间段不能重叠");
  });

  it("rejects out-of-range suggestions", () => {
    expect(() => parseEvaluationFixture({
      schemaVersion: 1,
      id: "out-of-range-suggestion",
      durationMs: 1_000,
      annotations: [
        { startMs: 0, endMs: 900, label: "keep" },
        { startMs: 900, endMs: 1_000, label: "remove" }
      ],
      suggestions: [{ startMs: 900, endMs: 1_100, riskLevel: "low", expectedRiskLevel: "low", selected: true }],
      captionSyncToleranceMs: 100,
      captionChecks: [{ actual: { startMs: 0, endMs: 100 }, expected: { startMs: 0, endMs: 100 } }]
    })).toThrow("时间段不能超出素材总时长");
  });

  it("rejects fixtures without any valid content", () => {
    expect(() => parseEvaluationFixture({
      schemaVersion: 1,
      id: "all-remove",
      durationMs: 1_000,
      annotations: [{ startMs: 0, endMs: 1_000, label: "remove" }],
      suggestions: [{ startMs: 0, endMs: 100, riskLevel: "low", expectedRiskLevel: "low", selected: true }],
      captionSyncToleranceMs: 100,
      captionChecks: [{ actual: { startMs: 0, endMs: 100 }, expected: { startMs: 0, endMs: 100 } }]
    })).toThrow("至少包含一段有效内容");
  });
});
