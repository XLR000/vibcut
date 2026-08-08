import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportJobSummary } from "../../shared/export/types";
import { subscribeToExportJobs, useExportStore } from "./exportStore";

const job: ExportJobSummary = {
  id: "export-1",
  projectId: "project-1",
  mediaAssetId: "asset-1",
  timelineId: "timeline-1",
  status: "running",
  resolution: "1080p",
  aspectRatio: "16:9",
  width: 1920,
  height: 1080,
  includeSubtitles: true,
  outputPath: "/tmp/result.mp4",
  progress: 42,
  phase: "rendering",
  message: "正在渲染视频",
  errorMessage: null,
  elapsedMs: 12_000,
  estimatedRemainingMs: 16_000,
  createdAt: 1,
  updatedAt: 2,
  startedAt: 1,
  completedAt: null
};

beforeEach(() => {
  useExportStore.setState({ projectId: null, mediaAssetId: null, jobs: [], status: "idle", errorMessage: null });
  window.vibcut = {
    getAppStatus: vi.fn(),
    projects: {} as never,
    media: {} as never,
    mediaTasks: {} as never,
    transcripts: {} as never,
    providers: {} as never,
    exports: {
      selectPath: vi.fn(),
      start: vi.fn().mockResolvedValue(job),
      list: vi.fn().mockResolvedValue([job]),
      cancel: vi.fn().mockResolvedValue({ ...job, status: "cancelled" }),
      retry: vi.fn().mockResolvedValue({ ...job, status: "queued" }),
      openLocation: vi.fn().mockResolvedValue(undefined),
      onUpdated: vi.fn((callback) => {
        callback({ ...job, progress: 65 });
        return () => undefined;
      })
    }
  };
});

describe("exportStore", () => {
  it("loads, starts and applies live export updates", async () => {
    await useExportStore.getState().load("project-1", "asset-1");
    expect(useExportStore.getState().jobs[0]?.progress).toBe(42);

    const unsubscribe = subscribeToExportJobs();
    expect(useExportStore.getState().jobs[0]?.progress).toBe(65);

    const started = await useExportStore.getState().start({
      projectId: "project-1",
      mediaAssetId: "asset-1",
      resolution: "1080p",
      aspectRatio: "16:9",
      includeSubtitles: true,
      outputPath: "/tmp/result.mp4"
    });
    expect(started).toBe(true);
    expect(window.vibcut?.exports?.start).toHaveBeenCalled();
    unsubscribe();
  });

  it("ignores updates owned by another project", async () => {
    await useExportStore.getState().load("project-1", "asset-1");
    useExportStore.getState().applyUpdate({ ...job, projectId: "project-2" });
    expect(useExportStore.getState().jobs).toEqual([job]);
  });
});
