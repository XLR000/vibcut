import type {
  AnalysisKind,
  SuggestionAction,
  SuggestionRiskLevel
} from "../../../src/shared/agent/types";
import type { TranscriptSegmentSummary } from "../../../src/shared/transcripts/types";

export const BUILTIN_TALKING_HEAD_SKILL_NAME = "内置口播粗剪";

export interface TalkingHeadDetection {
  kind: AnalysisKind;
  startMs: number;
  endMs: number;
  text: string;
  confidence: number;
  metadata: Record<string, string | number | boolean>;
  action: SuggestionAction;
  reason: string;
  riskLevel: SuggestionRiskLevel;
  selected: boolean;
}

export interface TalkingHeadAnalysisInput {
  segments: TranscriptSegmentSummary[];
  instruction: string;
}

const FILLERS = ["怎么说呢", "嗯", "呃", "额"];
const REDUNDANT_PHRASES = ["说实话", "坦白讲", "其实吧", "我个人觉得", "我觉得"];
const PROTECTED_CONTENT =
  /\d|[一二三四五六七八九十百千万亿]|我认为|我觉得|结论|但是|不过|然而|例如|比如|举个例子|承诺|一定|必须|保证|开心|难过|感受|情绪/u;
const PUNCTUATION_OR_SPACE = /[\s，。！？、,.!?;；:："“”'‘’（）()]/u;

export function analyzeTalkingHead(
  input: TalkingHeadAnalysisInput
): TalkingHeadDetection[] {
  const segments = [...input.segments].sort(
    (left, right) => left.startMs - right.startMs
  );
  const pauseThresholdMs = getPauseThreshold(input.instruction);
  const detections: TalkingHeadDetection[] = [];

  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const previous = segments[index - 1];

    if (previous && segment.startMs - previous.endMs >= pauseThresholdMs) {
      const durationMs = segment.startMs - previous.endMs;
      detections.push({
        kind: "pause",
        startMs: previous.endMs,
        endMs: segment.startMs,
        text: `停顿 ${(durationMs / 1_000).toFixed(1)} 秒`,
        confidence: 1,
        metadata: { durationMs, thresholdMs: pauseThresholdMs },
        action: "remove_pause",
        reason: "明显停顿会拖慢口播节奏，删除后不改变表达内容。",
        riskLevel: "low",
        selected: true
      });
    }

    if (previous && normalizeText(previous.text) === normalizeText(segment.text)) {
      const riskLevel = classifySemanticRisk(segment.text, "medium");
      detections.push({
        kind: "repetition",
        startMs: segment.startMs,
        endMs: segment.endMs,
        text: segment.text.trim(),
        confidence: 0.96,
        metadata: { repeatedSegmentId: previous.id },
        action: "remove_repetition",
        reason: "与上一句表达重复，建议保留第一次出现的内容。",
        riskLevel,
        selected: riskLevel === "low"
      });
    }

    detections.push(...detectFillers(segment));
    detections.push(...detectRepeatedPhrases(segment));
    detections.push(...detectRedundantPhrases(segment));
  }

  return deduplicateDetections(detections);
}

function getPauseThreshold(instruction: string): number {
  if (/节奏紧|紧一点|更快|压缩节奏|删停顿/u.test(instruction)) return 450;
  if (/自然一点|保留停顿|不要太紧|舒缓/u.test(instruction)) return 1_200;
  return 800;
}

function detectFillers(segment: TranscriptSegmentSummary): TalkingHeadDetection[] {
  const detections: TalkingHeadDetection[] = [];
  for (const filler of FILLERS) {
    let startIndex = segment.text.indexOf(filler);
    while (startIndex >= 0) {
      const endIndex = startIndex + filler.length;
      if (isIsolated(segment.text, startIndex, endIndex)) {
        const range = mapTextRangeToTime(segment, startIndex, endIndex);
        detections.push({
          kind: "filler",
          ...range,
          text: filler,
          confidence: 0.94,
          metadata: { filler },
          action: "remove_filler",
          reason: "孤立语气词不承载信息，删除后通常不改变原意。",
          riskLevel: "low",
          selected: true
        });
      }
      startIndex = segment.text.indexOf(filler, endIndex);
    }
  }
  return detections;
}

function detectRepeatedPhrases(segment: TranscriptSegmentSummary): TalkingHeadDetection[] {
  const detections: TalkingHeadDetection[] = [];
  const text = segment.text;
  for (let start = 0; start < text.length - 3; start += 1) {
    let bestMatch: { phrase: string; duplicateStart: number; end: number } | null = null;
    for (let length = 2; length <= Math.min(8, Math.floor((text.length - start) / 2)); length += 1) {
      const phrase = text.slice(start, start + length);
      if (!/[\p{L}\p{N}]/u.test(phrase)) continue;
      let duplicateStart = start + length;
      while (duplicateStart < text.length && PUNCTUATION_OR_SPACE.test(text[duplicateStart])) {
        duplicateStart += 1;
      }
      if (text.slice(duplicateStart, duplicateStart + length) === phrase) {
        bestMatch = { phrase, duplicateStart, end: duplicateStart + length };
      }
    }
    if (!bestMatch) continue;

    const range = mapTextRangeToTime(segment, bestMatch.duplicateStart, bestMatch.end);
    const riskLevel = classifySemanticRisk(bestMatch.phrase, "low");
    detections.push({
      kind: "repetition",
      ...range,
      text: bestMatch.phrase,
      confidence: 0.9,
      metadata: { repeatedPhrase: bestMatch.phrase },
      action: "remove_repetition",
      reason: "连续重复词会影响流畅度，建议保留第一次表达。",
      riskLevel,
      selected: riskLevel === "low"
    });
    start = bestMatch.end - 1;
  }
  return detections;
}

function detectRedundantPhrases(segment: TranscriptSegmentSummary): TalkingHeadDetection[] {
  return REDUNDANT_PHRASES.flatMap((phrase) => {
    const startIndex = segment.text.indexOf(phrase);
    if (startIndex < 0) return [];
    const riskLevel = classifySemanticRisk(phrase, "medium");
    return [{
      kind: "redundancy" as const,
      ...mapTextRangeToTime(segment, startIndex, startIndex + phrase.length),
      text: phrase,
      confidence: 0.72,
      metadata: { phrase },
      action: "remove_phrase" as const,
      reason: "这段可能是口头铺垫，删除可压缩节奏，但需要确认语气是否要保留。",
      riskLevel,
      selected: false
    }];
  });
}

function mapTextRangeToTime(
  segment: TranscriptSegmentSummary,
  startIndex: number,
  endIndex: number
): { startMs: number; endMs: number } {
  const textLength = Math.max(segment.text.length, 1);
  const durationMs = Math.max(segment.endMs - segment.startMs, 1);
  const startMs = Math.round(segment.startMs + durationMs * (startIndex / textLength));
  const endMs = Math.max(
    startMs + 80,
    Math.round(segment.startMs + durationMs * (endIndex / textLength))
  );
  return { startMs, endMs: Math.min(endMs, segment.endMs) };
}

function classifySemanticRisk(
  text: string,
  fallback: SuggestionRiskLevel
): SuggestionRiskLevel {
  return PROTECTED_CONTENT.test(text) ? "high" : fallback;
}

function isIsolated(text: string, start: number, end: number): boolean {
  const before = start === 0 || PUNCTUATION_OR_SPACE.test(text[start - 1]);
  const after = end === text.length || PUNCTUATION_OR_SPACE.test(text[end]);
  return before && after;
}

function normalizeText(text: string): string {
  return text.replace(/[^\p{L}\p{N}]/gu, "").toLocaleLowerCase();
}

function deduplicateDetections(
  detections: TalkingHeadDetection[]
): TalkingHeadDetection[] {
  const seen = new Set<string>();
  return detections
    .filter((detection) => detection.endMs > detection.startMs)
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs)
    .filter((detection) => {
      const key = `${detection.startMs}:${detection.endMs}:${detection.text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
