import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CropSettingsSummary } from "../../../src/shared/aspect/types";
import type { MediaAssetSummary } from "../../../src/shared/media/types";
import type { TimelineSummary } from "../../../src/shared/timeline/types";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import { mediaAssets, projects, timelineClips, timelines } from "../../db/schema";
import { ExportJobRepository } from "./exportJobRepository";
import type { ExportRenderer, ExportRenderRequest } from "./exportRenderer";
import { ExportService } from "./exportService";

let tempDir: string;
let database: AppDatabase;
let sourcePath: string;
let workingCopyPath: string;
let outputPath: string;
let timeline: TimelineSummary;
let asset: MediaAssetSummary;
let crop: CropSettingsSummary;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-export-service-"));
  sourcePath = path.join(tempDir, "source.mp4");
  workingCopyPath = path.join(tempDir, "working.mp4");
  outputPath = path.join(tempDir, "result.mp4");
  fs.writeFileSync(sourcePath, "source");
  fs.writeFileSync(workingCopyPath, "working");
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seedDatabase(database, sourcePath, workingCopyPath);
  timeline = {
    id: "timeline-1",
    projectId: "project-1",
    mediaAssetId: "asset-1",
    sourceDurationMs: 10_000,
    outputDurationMs: 4_500,
    currentVersionId: "version-1",
    clips: [
      {
        id: "clip-1",
        timelineId: "timeline-1",
        sourceAssetId: "asset-1",
        sourceStartMs: 1_000,
        sourceEndMs: 3_500,
        outputStartMs: 0,
        outputEndMs: 2_500,
        position: 0
      },
      {
        id: "clip-2",
        timelineId: "timeline-1",
        sourceAssetId: "asset-1",
        sourceStartMs: 5_000,
        sourceEndMs: 7_000,
        outputStartMs: 2_500,
        outputEndMs: 4_500,
        position: 1
      }
    ],
    subtitles: [{
      id: "subtitle-1",
      transcriptSegmentId: "segment-1",
      text: "第一句\n第二行",
      sourceStartMs: 1_000,
      sourceEndMs: 2_000,
      outputStartMs: 0,
      outputEndMs: 1_000
    }],
    canUndo: false,
    canRedo: false,
    updatedAt: 1
  };
  asset = {
    id: "asset-1",
    projectId: "project-1",
    sourcePath,
    workingCopyPath,
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 7,
    durationMs: 10_000,
    width: 1920,
    height: 1080,
    createdAt: 1
  };
  crop = {
    id: "crop-1",
    projectId: "project-1",
    mediaAssetId: "asset-1",
    aspectRatio: "16:9",
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
    updatedAt: 1
  };
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("ExportService", () => {
  it("renders to a temporary file, burns projected subtitles and atomically completes", async () => {
    let subtitleDuringRender = "";
    const renderer: ExportRenderer = {
      render: vi.fn(async (input: ExportRenderRequest) => {
        expect(input.inputPath).toBe(workingCopyPath);
        expect(input.outputWidth).toBe(1080);
        expect(input.outputHeight).toBe(1920);
        expect(input.outputPath).not.toBe(outputPath);
        subtitleDuringRender = fs.readFileSync(input.subtitlePath!, "utf8");
        input.onProgress({ progress: 50, elapsedMs: 12_000, estimatedRemainingMs: 12_000 });
        fs.writeFileSync(input.outputPath, "rendered");
      })
    };
    const service = createService(renderer, ["export-1"]);

    const job = service.start({
      projectId: "project-1",
      mediaAssetId: "asset-1",
      resolution: "1080p",
      aspectRatio: "9:16",
      includeSubtitles: true,
      outputPath
    });
    await waitFor(() => service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]?.status === "succeeded");

    expect(job.status).toBe("queued");
    expect(fs.readFileSync(outputPath, "utf8")).toBe("rendered");
    expect(subtitleDuringRender).toContain("00:00:00,000 --> 00:00:01,000");
    expect(subtitleDuringRender).toContain("第一句\n第二行");
    expect(fs.readdirSync(tempDir).some((name) => name.includes("export-1") && name !== "result.mp4")).toBe(false);
    expect(service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]).toMatchObject({
      status: "succeeded",
      progress: 100,
      elapsedMs: 12_000,
      estimatedRemainingMs: null
    });
  });

  it("cancels an active render and removes partial output", async () => {
    let started: () => void = () => undefined;
    const renderStarted = new Promise<void>((resolve) => { started = resolve; });
    const renderer: ExportRenderer = {
      render: vi.fn(async (input) => {
        fs.writeFileSync(input.outputPath, "partial");
        started();
        await new Promise<void>((_resolve, reject) => {
          input.signal.addEventListener("abort", () => reject(input.signal.reason), { once: true });
        });
      })
    };
    const service = createService(renderer, ["export-2"]);
    const job = service.start(defaultInput());
    await renderStarted;

    service.cancel({ jobId: job.id });
    await waitFor(() => service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]?.status === "cancelled");

    expect(fs.existsSync(outputPath)).toBe(false);
    expect(fs.readdirSync(tempDir).some((name) => name.includes("export-2"))).toBe(false);
  });

  it("retries a failed job with the same settings", async () => {
    let attempt = 0;
    const renderInputs: ExportRenderRequest[] = [];
    const renderer: ExportRenderer = {
      render: vi.fn(async (input) => {
        renderInputs.push(input);
        attempt += 1;
        if (attempt === 1) throw new Error("encoder failed");
        fs.writeFileSync(input.outputPath, "retry-success");
      })
    };
    const service = createService(renderer, ["export-3"]);
    const job = service.start(defaultInput());
    await waitFor(() => service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]?.status === "failed");
    timeline = { ...timeline, clips: [{ ...timeline.clips[0], sourceEndMs: 1_500 }] };
    crop = { ...crop, cropX: 1, cropScale: 2 };

    const retried = service.retry({ jobId: job.id });
    await waitFor(() => service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]?.status === "succeeded");

    expect(retried).toMatchObject({ id: job.id, resolution: "1080p", includeSubtitles: true });
    expect(renderInputs[1].clips).toHaveLength(2);
    expect(renderInputs[1].crop).toMatchObject({ cropX: 0.5, cropScale: 1 });
    expect(fs.readFileSync(outputPath, "utf8")).toBe("retry-success");
  });

  it("blocks source overwrite and requires confirmation for an existing target", () => {
    const service = createService({ render: vi.fn() }, ["export-4"]);
    expect(() => service.start({ ...defaultInput(), outputPath: sourcePath })).toThrow("不能覆盖源素材");
    fs.writeFileSync(outputPath, "existing");
    expect(() => service.start(defaultInput())).toThrow("目标文件已存在");
  });

  it("blocks a different path that points to the same source file", () => {
    const sourceAlias = path.join(tempDir, "source-alias.mp4");
    fs.linkSync(sourcePath, sourceAlias);
    const service = createService({ render: vi.fn() }, ["export-5"]);

    expect(() => service.start({
      ...defaultInput(),
      outputPath: sourceAlias,
      overwriteExisting: true
    })).toThrow("不能覆盖源素材");
    expect(fs.readFileSync(sourcePath, "utf8")).toBe("source");
  });

  it("does not overwrite a target created while rendering", async () => {
    const renderer: ExportRenderer = {
      render: vi.fn(async (input) => {
        fs.writeFileSync(input.outputPath, "rendered");
        fs.writeFileSync(outputPath, "appeared-during-render");
      })
    };
    const service = createService(renderer, ["export-6"]);
    service.start(defaultInput());

    await waitFor(() => service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]?.status === "failed");

    expect(fs.readFileSync(outputPath, "utf8")).toBe("appeared-during-render");
    expect(service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]?.errorMessage).toContain("导出期间");
  });

  it("replaces only the unchanged target that the user confirmed", async () => {
    fs.writeFileSync(outputPath, "confirmed-old-file");
    const renderer: ExportRenderer = {
      render: vi.fn(async (input) => fs.writeFileSync(input.outputPath, "confirmed-new-file"))
    };
    const service = createService(renderer, ["export-7"]);
    service.start({ ...defaultInput(), overwriteExisting: true });

    await waitFor(() => service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]?.status === "succeeded");
    expect(fs.readFileSync(outputPath, "utf8")).toBe("confirmed-new-file");
  });

  it("preserves a confirmed target if it changes while rendering", async () => {
    fs.writeFileSync(outputPath, "confirmed-old-file");
    const renderer: ExportRenderer = {
      render: vi.fn(async (input) => {
        fs.writeFileSync(input.outputPath, "rendered");
        fs.writeFileSync(outputPath, "changed-during-render");
      })
    };
    const service = createService(renderer, ["export-8"]);
    service.start({ ...defaultInput(), overwriteExisting: true });

    await waitFor(() => service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]?.status === "failed");
    expect(fs.readFileSync(outputPath, "utf8")).toBe("changed-during-render");
    expect(service.list({ projectId: "project-1", mediaAssetId: "asset-1" })[0]?.errorMessage).toContain("发生变化");
  });
});

function createService(renderer: ExportRenderer, ids: string[]): ExportService {
  const repository = new ExportJobRepository(database, () => 100, () => ids.shift() ?? "export-next");
  return new ExportService({
    repository,
    timelineService: { getState: () => timeline },
    mediaImportService: { getAsset: () => asset },
    cropSettingsService: { getState: () => crop },
    renderer,
    now: () => 100
  });
}

function defaultInput() {
  return {
    projectId: "project-1",
    mediaAssetId: "asset-1",
    resolution: "1080p" as const,
    aspectRatio: "16:9" as const,
    includeSubtitles: true,
    outputPath
  };
}

function seedDatabase(databaseToSeed: AppDatabase, source: string, working: string): void {
  databaseToSeed.db.insert(projects).values({
    id: "project-1", name: "Export", projectPath: tempDir, settingsJson: "{}", createdAt: 1, updatedAt: 1
  }).run();
  databaseToSeed.db.insert(mediaAssets).values({
    id: "asset-1", projectId: "project-1", sourcePath: source, workingCopyPath: working,
    fileName: "source.mp4", fileType: "video", mimeType: "video/mp4", sizeBytes: 7,
    durationMs: 10_000, resolutionJson: JSON.stringify({ width: 1920, height: 1080 }), createdAt: 1
  }).run();
  databaseToSeed.db.insert(timelines).values({
    id: "timeline-1", projectId: "project-1", mediaAssetId: "asset-1",
    sourceDurationMs: 10_000, createdAt: 1, updatedAt: 1
  }).run();
  databaseToSeed.db.insert(timelineClips).values({
    id: "clip-db", timelineId: "timeline-1", sourceAssetId: "asset-1",
    sourceStartMs: 0, sourceEndMs: 10_000, outputStartMs: 0, outputEndMs: 10_000,
    position: 0, createdAt: 1, updatedAt: 1
  }).run();
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let index = 0; index < 100; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Condition was not met");
}
