import { describe, expect, it, vi } from "vitest";
import type { TranscriptSummary } from "../../src/shared/transcripts/types";
import { WorkflowCoordinator } from "./workflowCoordinator";

describe("WorkflowCoordinator", () => {
  it("ensures existing transcripts and future ready events", () => {
    const listeners: Array<(transcript: TranscriptSummary) => void> = [];
    const ensureDefault = vi.fn();
    const ensureSubtitleTrack = vi.fn();
    const coordinator = new WorkflowCoordinator({
      transcripts: {
        listContexts: () => [{
          projectId: "project-1",
          mediaAssetId: "video-1",
          transcriptId: "transcript-1"
        }],
        onReady: (next) => {
          listeners.push(next);
          return () => { listeners.splice(listeners.indexOf(next), 1); };
        }
      },
      agentRuns: { ensureDefault },
      subtitleTracks: { ensureDefault: ensureSubtitleTrack }
    });

    coordinator.start();
    expect(ensureDefault).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1"
    });
    expect(ensureSubtitleTrack).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1"
    });

    listeners[0](transcript("project-2", "video-2"));
    expect(ensureDefault).toHaveBeenLastCalledWith({
      projectId: "project-2",
      mediaAssetId: "video-2"
    });
    expect(ensureSubtitleTrack).toHaveBeenLastCalledWith({
      projectId: "project-2",
      mediaAssetId: "video-2"
    });

    coordinator.stop();
    expect(listeners).toHaveLength(0);
  });

  it("contains coordination errors instead of breaking transcript creation", () => {
    const onError = vi.fn();
    const coordinator = new WorkflowCoordinator({
      transcripts: {
        listContexts: () => [{
          projectId: "project-1",
          mediaAssetId: "video-1",
          transcriptId: "transcript-1"
        }],
        onReady: () => () => undefined
      },
      agentRuns: {
        ensureDefault: () => { throw new Error("provider unavailable"); }
      },
      onError
    });

    expect(() => coordinator.start()).not.toThrow();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({
      message: "provider unavailable"
    }));
  });
});

function transcript(projectId: string, mediaAssetId: string): TranscriptSummary {
  return {
    id: `transcript-${mediaAssetId}`,
    projectId,
    mediaAssetId,
    sourceAssetId: null,
    language: "zh",
    confidence: null,
    createdAt: 1,
    updatedAt: 1,
    segments: []
  };
}
