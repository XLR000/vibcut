import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import {
  clipSuggestions,
  editVersions,
  mediaAssets,
  projects,
  transcriptSegments,
  transcripts
} from "../db/schema";
import { EditDecisionService } from "./editDecisionService";
import { TimelineService } from "./timelineService";
import { TranscriptService } from "./transcriptService";
import { SubtitleTrackService } from "./subtitleTrackService";

let tempDir: string;
let database: AppDatabase;
let service: TimelineService;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-timeline-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seed(database);
  let id = 0;
  const idFactory = () => `timeline-id-${++id}`;
  service = new TimelineService(
    database,
    new TranscriptService(database),
    new EditDecisionService(idFactory),
    () => 100 + id,
    idFactory
  );
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("TimelineService", () => {
  it("applies selected suggestions into compressed video and subtitle tracks", async () => {
    const timeline = await service.applySuggestions({
      projectId: "project-1",
      mediaAssetId: "video-1",
      selectedSuggestionIds: ["suggestion-1"]
    });

    expect(timeline.outputDurationMs).toBe(9_000);
    expect(timeline.clips).toEqual([
      expect.objectContaining({ sourceStartMs: 0, sourceEndMs: 1_000 }),
      expect.objectContaining({ sourceStartMs: 2_000, sourceEndMs: 10_000, outputStartMs: 1_000 })
    ]);
    expect(timeline.subtitles.map((item) => item.text)).toEqual(["开场", "保留句", "结尾"]);
    expect(timeline.canUndo).toBe(true);
    expect(database.db.select().from(mediaAssets).get()?.sourcePath).toBe("/tmp/original.mp4");

    const restored = service.undo({ projectId: "project-1", timelineId: timeline.id });
    expect(restored.clips).toEqual([
      expect.objectContaining({ sourceStartMs: 0, sourceEndMs: 10_000 })
    ]);
    expect(service.redo({ projectId: "project-1", timelineId: timeline.id }).clips)
      .toHaveLength(2);
  });

  it("adjusts boundaries at 0.1 seconds and supports undo, redo and delete", async () => {
    let timeline = await applyDefault();
    const secondClip = timeline.clips[1];
    timeline = service.adjustBoundary({
      projectId: "project-1",
      timelineId: timeline.id,
      clipId: secondClip.id,
      edge: "start",
      deltaMs: 100
    });
    expect(timeline.clips[1].sourceStartMs).toBe(2_100);
    expect(timeline.canUndo).toBe(true);

    timeline = service.undo({ projectId: "project-1", timelineId: timeline.id });
    expect(timeline.clips[1].sourceStartMs).toBe(2_000);
    expect(timeline.canRedo).toBe(true);
    timeline = service.redo({ projectId: "project-1", timelineId: timeline.id });
    expect(timeline.clips[1].sourceStartMs).toBe(2_100);

    timeline = service.deleteClip({
      projectId: "project-1",
      timelineId: timeline.id,
      clipId: timeline.clips[0].id
    });
    expect(timeline.clips).toHaveLength(1);
    expect(service.undo({ projectId: "project-1", timelineId: timeline.id }).clips).toHaveLength(2);
  });

  it("uses edited subtitle cues and removes disabled or hidden cues", async () => {
    const timeline = await applyDefault();
    const subtitles = new SubtitleTrackService(database);
    let track = subtitles.getState({ projectId: "project-1", mediaAssetId: "video-1" })!;
    const firstVisibleCue = track.cues.find((cue) => cue.text === "开场")!;
    track = subtitles.updateCue({
      projectId: "project-1",
      cueId: firstVisibleCue.id,
      text: "新的开场"
    });
    const hiddenCue = track.cues.find((cue) => cue.text === "保留句")!;
    subtitles.updateCue({ projectId: "project-1", cueId: hiddenCue.id, hidden: true });

    expect(service.getState({ projectId: "project-1", mediaAssetId: "video-1" })
      ?.subtitles.map((subtitle) => subtitle.text)).toEqual(["新的开场", "结尾"]);

    subtitles.updateTrack({
      projectId: "project-1",
      mediaAssetId: "video-1",
      enabled: false
    });
    expect(service.getState({ projectId: "project-1", mediaAssetId: "video-1" })?.subtitles)
      .toEqual([]);
    expect(timeline.clips).toHaveLength(2);
  });

  it("keeps the previous timeline when an apply request is invalid", async () => {
    const previous = await applyDefault();

    await expect(service.applySuggestions({
      projectId: "project-1",
      mediaAssetId: "video-1",
      selectedSuggestionIds: ["missing"]
    })).rejects.toThrow("不属于当前项目");

    expect(service.getState({ projectId: "project-1", mediaAssetId: "video-1" }))
      .toEqual(expect.objectContaining({
        currentVersionId: previous.currentVersionId,
        clips: previous.clips
      }));
  });

  it("cancels an apply before it writes a timeline", async () => {
    const pending = service.applySuggestions({
      projectId: "project-1",
      mediaAssetId: "video-1",
      selectedSuggestionIds: ["suggestion-1"]
    });
    expect(service.cancelApply({ projectId: "project-1", mediaAssetId: "video-1" })).toBe(true);

    await expect(pending).rejects.toThrow("时间线应用已取消");
    expect(service.getState({ projectId: "project-1", mediaAssetId: "video-1" })).toBeNull();
  });

  it("retains at most twenty edit versions", async () => {
    let timeline = await applyDefault();
    for (let index = 0; index < 21; index += 1) {
      timeline = service.adjustBoundary({
        projectId: "project-1",
        timelineId: timeline.id,
        clipId: timeline.clips[1].id,
        edge: "start",
        deltaMs: index % 2 === 0 ? 100 : -100
      });
    }
    expect(database.db.select().from(editVersions).all().length).toBe(20);
  });
});

function applyDefault() {
  return service.applySuggestions({
    projectId: "project-1",
    mediaAssetId: "video-1",
    selectedSuggestionIds: ["suggestion-1"]
  });
}

function seed(target: AppDatabase): void {
  target.db.insert(projects).values({
    id: "project-1", name: "时间线", projectPath: tempDir, settingsJson: "{}",
    createdAt: 1, updatedAt: 1, deletedAt: null
  }).run();
  target.db.insert(mediaAssets).values({
    id: "video-1", projectId: "project-1", sourcePath: "/tmp/original.mp4",
    workingCopyPath: "/tmp/working.mp4", fileName: "talk.mp4", fileType: "video",
    mimeType: "video/mp4", sizeBytes: 1, durationMs: 10_000, resolutionJson: null, createdAt: 1
  }).run();
  target.db.insert(transcripts).values({
    id: "transcript-1", projectId: "project-1", mediaAssetId: "video-1",
    sourceAssetId: null, language: "zh", confidence: null, createdAt: 1, updatedAt: 1
  }).run();
  target.db.insert(transcriptSegments).values([
    segment("segment-1", 0, 800, "开场", 0),
    segment("segment-2", 2_000, 3_000, "保留句", 1),
    segment("segment-3", 8_000, 9_000, "结尾", 2)
  ]).run();
  target.db.insert(clipSuggestions).values({
    id: "suggestion-1", projectId: "project-1", mediaAssetId: "video-1",
    analysisResultId: null, startMs: 1_000, endMs: 2_000, originalText: "停顿",
    action: "remove_pause", reason: "明显停顿", riskLevel: "low", selected: 1,
    status: "pending", createdAt: 1, updatedAt: 1
  }).run();
}

function segment(id: string, startMs: number, endMs: number, text: string, position: number) {
  return { id, transcriptId: "transcript-1", startMs, endMs, text, confidence: null, position };
}
