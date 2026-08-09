import { describe, expect, it } from "vitest";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import { parseModelDetections } from "./modelDetectionParser";

const UNKNOWN_PROVIDER_CREDENTIALS = [
  ["Authorization header", ["Authorization: ", "Bearer ", "sk", "-provider-returned-secret-1234"].join("")],
  ["Bearer token", ["Bear", "er provider-returned-token-1234"].join("")],
  ["API key assignment", ["api", "_key=provider-returned-secret-1234"].join("")],
  ["credential-like secret", ["sk", "-provider-returned-secret-1234"].join("")]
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
});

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
