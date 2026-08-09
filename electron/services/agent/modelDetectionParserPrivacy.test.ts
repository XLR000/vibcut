import { describe, expect, it } from "vitest";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import { parseModelDetections } from "./modelDetectionParser";

const UNKNOWN_PROVIDER_CREDENTIALS = [
  ["Authorization header", ["Authorization: ", "Bearer ", "sk", "-provider-returned-secret-1234"].join("")],
  ["Bearer token", ["Bear", "er provider-returned-token-1234"].join("")],
  ["API key assignment", ["API", " Key: provider-returned-secret-1234"].join("")],
  ["GitHub credential", ["gh", "p_", "A".repeat(36)].join("")],
  ["AWS access key", ["AK", "IA", "A".repeat(16)].join("")],
  ["Slack credential", ["xo", "xb-123456789012-123456789012-", "A".repeat(24)].join("")],
  ["OpenAI-compatible credential", ["sk", "-proj-", "A".repeat(24)].join("")],
  ["JWT", ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "signature123456"].join(".")]
] as const;

describe("parseModelDetections provider output privacy", () => {
  it.each(UNKNOWN_PROVIDER_CREDENTIALS)("rejects an unknown %s", (_label, credential) => {
    const response = JSON.stringify({
      detections: [{
        startMs: 1_000,
        endMs: 2_000,
        action: "remove_phrase",
        reason: `模型返回 ${credential}`,
        riskLevel: "high"
      }]
    });

    const error = captureError(() => parseModelDetections(response, transcript()));

    expect(error.message).toBe("模型未返回有效剪辑建议");
    expect(error.message).not.toContain(credential);
    expect(error.stack ?? "").not.toContain(credential);
  });

  it.each([
    ["decoded API Key", ["API", " Key: provider-returned-secret-5678"].join("")],
    ["decoded Authorization Bearer", ["Authorization: ", "Bearer ", "provider-returned-token-5678"].join("")]
  ])("rejects a %s after JSON Unicode escape decoding", (_label, credential) => {
    const response = detectionResponse(unicodeEscape(credential));

    const error = captureError(() => parseModelDetections(response, transcript()));

    expect(error.message).toBe("模型未返回有效剪辑建议");
    expect(error.message).not.toContain(credential);
    expect(error.stack ?? "").not.toContain(credential);
  });

  it("preserves legal prose controls in parsed detection fields", () => {
    const reason = "Bearer authentication; https://example.com; 抖音/小红书; A/B test";

    const result = parseModelDetections(detectionResponse(reason), transcript());

    expect(result).toHaveLength(1);
    expect(result[0]?.reason).toBe(reason);
  });
});

function detectionResponse(reasonJsonContents: string): string {
  return [
    '{"detections":[{"startMs":1000,"endMs":2000,"action":"remove_phrase","reason":"',
    reasonJsonContents,
    '","riskLevel":"high"}]}'
  ].join("");
}

function unicodeEscape(value: string): string {
  return [...value]
    .map((character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`)
    .join("");
}

function captureError(operation: () => unknown): Error {
  try {
    operation();
  } catch (reason) {
    if (reason instanceof Error) return reason;
  }
  throw new Error("Expected model response parsing to fail");
}

function transcript(): TranscriptSummary {
  return {
    id: "transcript-round-five",
    projectId: "project-round-five",
    mediaAssetId: "media-round-five",
    sourceAssetId: null,
    language: "zh",
    confidence: 0.98,
    createdAt: 1,
    updatedAt: 1,
    segments: [{
      id: "segment-round-five",
      transcriptId: "transcript-round-five",
      startMs: 1_000,
      endMs: 2_000,
      text: "保留这句话",
      confidence: 0.98,
      position: 0
    }]
  };
}
