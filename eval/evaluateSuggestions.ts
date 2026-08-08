import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const intervalSchema = z.object({
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().positive()
}).refine((value) => value.endMs > value.startMs, "时间段结束时间必须晚于开始时间");
const riskLevelSchema = z.enum(["low", "medium", "high"]);

const fixtureSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().trim().min(1),
  durationMs: z.number().int().positive(),
  annotations: z.array(intervalSchema.and(z.object({
    label: z.enum(["keep", "remove"]),
    text: z.string().optional()
  }))).min(1),
  suggestions: z.array(intervalSchema.and(z.object({
    riskLevel: riskLevelSchema,
    expectedRiskLevel: riskLevelSchema,
    selected: z.boolean()
  }))).min(1),
  captionSyncToleranceMs: z.number().int().nonnegative(),
  captionChecks: z.array(z.object({
    text: z.string().optional(),
    actual: intervalSchema,
    expected: intervalSchema
  })).min(1)
});

export type EvaluationFixture = z.infer<typeof fixtureSchema>;

export interface EvaluationResult {
  fixtureId: string;
  validContentDurationMs: number;
  falseDeletedValidDurationMs: number;
  falseDeletionRate: number;
  lowRiskClassificationAccuracy: number;
  captionSyncAccuracy: number;
  captionMaxBoundaryErrorMs: number;
  highRiskAutoSelected: number;
  passed: boolean;
}

interface Interval {
  startMs: number;
  endMs: number;
}

export function parseEvaluationFixture(value: unknown): EvaluationFixture {
  const fixture = fixtureSchema.parse(value);
  if (!fixture.annotations.some((annotation) => annotation.label === "keep")) {
    throw new Error("标注必须至少包含一段有效内容");
  }
  const annotations = [...fixture.annotations].sort(byStart);
  for (let index = 1; index < annotations.length; index += 1) {
    if (annotations[index].startMs < annotations[index - 1].endMs) {
      throw new Error("标注时间段不能重叠");
    }
  }
  const allIntervals = [
    ...fixture.annotations,
    ...fixture.suggestions,
    ...fixture.captionChecks.flatMap((caption) => [caption.actual, caption.expected])
  ];
  if (allIntervals.some((interval) => interval.endMs > fixture.durationMs)) {
    throw new Error("时间段不能超出素材总时长");
  }
  return fixture;
}

export function evaluateFixture(input: EvaluationFixture): EvaluationResult {
  const fixture = parseEvaluationFixture(input);
  const validIntervals = fixture.annotations.filter((item) => item.label === "keep");
  const selected = mergeIntervals(fixture.suggestions.filter((item) => item.selected));
  const validContentDurationMs = duration(validIntervals);
  const falseDeletedValidDurationMs = validIntervals.reduce((total, valid) =>
    total + selected.reduce((sum, suggestion) => sum + overlap(valid, suggestion), 0), 0);
  const falseDeletionRate = falseDeletedValidDurationMs / validContentDurationMs;
  const lowRiskClassificationAccuracy = fixture.suggestions.filter((suggestion) =>
    (suggestion.riskLevel === "low") === (suggestion.expectedRiskLevel === "low")
  ).length / fixture.suggestions.length;
  const captionBoundaryErrors = fixture.captionChecks.map((caption) => Math.max(
    Math.abs(caption.actual.startMs - caption.expected.startMs),
    Math.abs(caption.actual.endMs - caption.expected.endMs)
  ));
  const captionSyncAccuracy = captionBoundaryErrors.filter((errorMs) =>
    errorMs <= fixture.captionSyncToleranceMs
  ).length / fixture.captionChecks.length;
  const captionMaxBoundaryErrorMs = Math.max(...captionBoundaryErrors);
  const highRiskAutoSelected = fixture.suggestions.filter((item) =>
    item.selected && item.riskLevel === "high"
  ).length;
  return {
    fixtureId: fixture.id,
    validContentDurationMs,
    falseDeletedValidDurationMs,
    falseDeletionRate,
    lowRiskClassificationAccuracy,
    captionSyncAccuracy,
    captionMaxBoundaryErrorMs,
    highRiskAutoSelected,
    passed: falseDeletionRate <= 0.05
      && highRiskAutoSelected === 0
      && lowRiskClassificationAccuracy === 1
      && captionSyncAccuracy === 1
  };
}

export function evaluateDirectory(directory: string): EvaluationResult[] {
  const files = fs.readdirSync(directory)
    .filter((fileName) => fileName.endsWith(".json"))
    .sort();
  if (files.length === 0) throw new Error("评估目录中没有 JSON 样例");
  return files.map((fileName) => {
    const value: unknown = JSON.parse(fs.readFileSync(path.join(directory, fileName), "utf8"));
    return evaluateFixture(parseEvaluationFixture(value));
  });
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  return [...intervals].sort(byStart).reduce<Interval[]>((merged, interval) => {
    const previous = merged.at(-1);
    if (!previous || interval.startMs > previous.endMs) {
      merged.push({ startMs: interval.startMs, endMs: interval.endMs });
    } else {
      previous.endMs = Math.max(previous.endMs, interval.endMs);
    }
    return merged;
  }, []);
}

function overlap(left: Interval, right: Interval): number {
  return Math.max(0, Math.min(left.endMs, right.endMs) - Math.max(left.startMs, right.startMs));
}

function duration(intervals: Interval[]): number {
  return intervals.reduce((total, interval) => total + interval.endMs - interval.startMs, 0);
}

function byStart(left: Interval, right: Interval): number {
  return left.startMs - right.startMs || left.endMs - right.endMs;
}

function main(): void {
  const directory = path.resolve(process.argv[2] ?? "eval/fixtures");
  const results = evaluateDirectory(directory);
  for (const result of results) {
    console.log(`${result.passed ? "PASS" : "FAIL"} ${result.fixtureId} 误删率 ${(result.falseDeletionRate * 100).toFixed(2)}% 低风险分类准确率 ${(result.lowRiskClassificationAccuracy * 100).toFixed(2)}% 字幕同步正确率 ${(result.captionSyncAccuracy * 100).toFixed(2)}% 最大字幕边界误差 ${result.captionMaxBoundaryErrorMs}ms 高风险自动选中 ${result.highRiskAutoSelected}`);
  }
  if (results.some((result) => !result.passed)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
