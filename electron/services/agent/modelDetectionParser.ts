import { z } from "zod";
import type {
  AnalysisKind,
  SuggestionAction,
  SuggestionRiskLevel
} from "../../../src/shared/agent/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { TalkingHeadDetection } from "../skills/builtinTalkingHeadSkill";
import { containsSecret } from "./outboundContextSanitizer";

const modelResponseSchema = z.object({
  detections: z.array(z.unknown())
}).strict();

const modelDetectionSchema = z.object({
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  action: z.enum(["remove_pause", "remove_repetition", "remove_filler", "remove_phrase"]),
  reason: z.string().trim().min(1),
  riskLevel: z.enum(["low", "medium", "high"])
}).strict();

const ACTION_KIND: Record<SuggestionAction, AnalysisKind> = {
  remove_pause: "pause",
  remove_repetition: "repetition",
  remove_filler: "filler",
  remove_phrase: "redundancy"
};

const RISK_RANK: Record<SuggestionRiskLevel, number> = { low: 0, medium: 1, high: 2 };
const FACTUAL_NUMBER = /\d|[零一二三四五六七八九十百千万亿]+(?:个|年|次|项|天|月|小时|分钟|秒|人|元|条|位|种|份|家|款|点)/u;
const EXPLICIT_FILLER = /^(?:嗯|呃|额|那个|啊|唔|em|um|uh)+$/iu;
const EXPLICIT_SILENCE = /^(?:停顿|静音|无声|silence|pause)$/iu;

export function parseModelDetections(
  text: string,
  transcript: TranscriptSummary
): TalkingHeadDetection[] {
  const parsed = parseModelResponse(text);
  const segments = [...transcript.segments].sort(
    (left, right) => left.startMs - right.startMs || left.endMs - right.endMs
  );
  if (!segments.length) return [];

  const transcriptStartMs = segments[0].startMs;
  const transcriptEndMs = segments.reduce(
    (latest, segment) => Math.max(latest, segment.endMs), segments[0].endMs
  );

  return parsed.detections.flatMap((item) => {
    const validation = modelDetectionSchema.safeParse(item);
    if (!validation.success) return [];

    const detection = validation.data;
    if (
      detection.endMs <= detection.startMs
      || detection.startMs < transcriptStartMs
      || detection.endMs > transcriptEndMs
    ) {
      return [];
    }

    const detectionText = segments
      .filter((segment) => segment.endMs > detection.startMs && segment.startMs < detection.endMs)
      .map((segment) => segment.text.trim())
      .filter(Boolean)
      .join(" ") || "模型建议剪辑区间";
    const riskLevel = enforceRiskFloor(detection, detectionText);

    return [{
      kind: ACTION_KIND[detection.action],
      startMs: detection.startMs,
      endMs: detection.endMs,
      text: detectionText,
      confidence: 0.7,
      metadata: { source: "model" },
      action: detection.action,
      reason: detection.reason,
      riskLevel,
      selected: riskLevel === "low"
    } satisfies TalkingHeadDetection];
  });
}

function enforceRiskFloor(
  detection: z.infer<typeof modelDetectionSchema>,
  detectionText: string
): SuggestionRiskLevel {
  if (FACTUAL_NUMBER.test(detectionText)) return "high";
  if (detection.action === "remove_phrase" || detection.action === "remove_repetition") {
    return "high";
  }
  if (detection.action === "remove_filler" && EXPLICIT_FILLER.test(normalizeForRisk(detectionText))) {
    return detection.riskLevel;
  }
  if (detection.action === "remove_pause" && EXPLICIT_SILENCE.test(normalizeForRisk(detectionText))) {
    return detection.riskLevel;
  }
  return "high";
}

function normalizeForRisk(value: string): string {
  return value.replace(/[\s\p{P}\p{S}]/gu, "");
}

export function mergeModelDetections(
  local: TalkingHeadDetection[],
  model: TalkingHeadDetection[]
): TalkingHeadDetection[] {
  const merged = [...local];
  for (const modelDetection of model) {
    const overlappingIndex = merged.findIndex((localDetection) =>
      hasHighOverlap(localDetection, modelDetection)
    );
    if (overlappingIndex < 0) {
      merged.push(modelDetection);
      continue;
    }

    const localDetection = merged[overlappingIndex];
    const riskLevel = higherRisk(localDetection.riskLevel, modelDetection.riskLevel);
    merged[overlappingIndex] = {
      ...modelDetection,
      riskLevel,
      selected: riskLevel === "low"
    };
  }
  return merged.sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
}

function parseModelResponse(text: string): z.infer<typeof modelResponseSchema> {
  const json = extractJson(text);
  try {
    const parsed: unknown = JSON.parse(json);
    assertNoSecrets(parsed);
    const validation = modelResponseSchema.safeParse(parsed);
    if (validation.success) return validation.data;
  } catch {
    // External response text must not be surfaced through the failure message.
  }
  throw new Error("模型未返回有效剪辑建议");
}

function assertNoSecrets(value: unknown): void {
  if (typeof value === "string") {
    if (containsSecret(value)) throw new Error("Unsafe provider output");
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertNoSecrets(item);
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) assertNoSecrets(item);
  }
}

function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/iu);
  return fenced?.[1]?.trim() ?? text.trim();
}

function higherRisk(
  left: SuggestionRiskLevel,
  right: SuggestionRiskLevel
): SuggestionRiskLevel {
  return RISK_RANK[left] >= RISK_RANK[right] ? left : right;
}

function hasHighOverlap(left: TalkingHeadDetection, right: TalkingHeadDetection): boolean {
  const overlapMs = Math.max(0, Math.min(left.endMs, right.endMs) - Math.max(left.startMs, right.startMs));
  const shorterDurationMs = Math.min(left.endMs - left.startMs, right.endMs - right.startMs);
  return shorterDurationMs > 0 && overlapMs / shorterDurationMs >= 0.8;
}
