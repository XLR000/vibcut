import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VibCutApi } from "../../shared/ipc/types";
import { useTranscriptStore } from "./transcriptStore";

const segment = {
  id: "segment-1",
  transcriptId: "transcript-1",
  startMs: 0,
  endMs: 1_000,
  text: "原文",
  confidence: null,
  position: 0
};

beforeEach(() => {
  useTranscriptStore.setState({
    transcript: {
      id: "transcript-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      sourceAssetId: null,
      language: "zh",
      confidence: null,
      createdAt: 1,
      updatedAt: 1,
      segments: [segment]
    },
    tasks: [],
    projectId: "project-1",
    status: "ready",
    errorMessage: null
  });
});

describe("transcriptStore segment saves", () => {
  it("does not treat a stale save response as a failure", async () => {
    let resolveOld: (value: typeof segment) => void = () => undefined;
    window.vibcut = {
      transcripts: {
        updateSegment: vi
          .fn()
          .mockImplementationOnce(
            () => new Promise<typeof segment>((resolve) => {
              resolveOld = resolve;
            })
          )
          .mockResolvedValueOnce({ ...segment, text: "最新文本" })
      }
    } as unknown as VibCutApi;

    const oldSave = useTranscriptStore
      .getState()
      .updateSegment("project-1", segment.id, "旧文本");
    const latestSave = useTranscriptStore
      .getState()
      .updateSegment("project-1", segment.id, "最新文本");
    expect(await latestSave).toBe(true);
    resolveOld({ ...segment, text: "旧文本" });

    expect(await oldSave).toBe(true);
    expect(useTranscriptStore.getState().transcript?.segments[0].text).toBe("最新文本");
  });
});
