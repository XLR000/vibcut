import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { mediaAssets, projects, transcriptSegments, transcripts } from "../db/schema";
import { SubtitleTrackService } from "./subtitleTrackService";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-subtitle-track-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  seed(database);
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("SubtitleTrackService", () => {
  it("creates one persistent cue per transcript segment", () => {
    let index = 0;
    const service = new SubtitleTrackService(database, () => 10, () => `subtitle-${++index}`);
    const first = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });
    const second = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(first?.cues.map((cue) => cue.text)).toEqual(["第一句", "第二句"]);
    expect(second?.id).toBe(first?.id);
    expect(second?.cues.map((cue) => cue.id)).toEqual(first?.cues.map((cue) => cue.id));
  });

  it("edits, hides and restores a cue without losing its source text", () => {
    let index = 0;
    const service = new SubtitleTrackService(database, () => 20 + index, () => `subtitle-${++index}`);
    const track = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" })!;
    const cue = track.cues[0];

    let updated = service.updateCue({
      projectId: "project-1",
      cueId: cue.id,
      text: "发布版第一句",
      hidden: true
    });
    expect(updated.cues[0]).toEqual(expect.objectContaining({
      text: "发布版第一句",
      originalText: "第一句",
      hidden: true
    }));

    updated = service.updateCue({
      projectId: "project-1",
      cueId: cue.id,
      restoreOriginal: true,
      hidden: false
    });
    expect(updated.cues[0]).toEqual(expect.objectContaining({ text: "第一句", hidden: false }));
    expect(service.updateTrack({
      projectId: "project-1",
      mediaAssetId: "video-1",
      enabled: false
    }).enabled).toBe(false);
  });

  it("rejects invalid or cross-project cue updates", () => {
    const service = new SubtitleTrackService(database, () => 10, () => crypto.randomUUID());
    const track = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" })!;
    expect(() => service.updateCue({
      projectId: "project-1",
      cueId: track.cues[0].id,
      text: "中".repeat(81)
    })).toThrow("80 个字符");
    expect(() => service.updateCue({
      projectId: "other-project",
      cueId: track.cues[0].id,
      hidden: true
    })).toThrow("不存在");
  });
});

function seed(target: AppDatabase): void {
  target.db.insert(projects).values({
    id: "project-1",
    name: "字幕",
    projectPath: tempDir,
    settingsJson: JSON.stringify({ targetAspectRatio: "16:9" }),
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null
  }).run();
  target.db.insert(mediaAssets).values({
    id: "video-1",
    projectId: "project-1",
    sourcePath: "/tmp/source.mp4",
    workingCopyPath: "/tmp/source.mp4",
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 1,
    durationMs: 3_000,
    resolutionJson: null,
    createdAt: 1
  }).run();
  target.db.insert(transcripts).values({
    id: "transcript-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    sourceAssetId: null,
    language: "zh",
    confidence: null,
    createdAt: 1,
    updatedAt: 1
  }).run();
  target.db.insert(transcriptSegments).values([
    { id: "segment-1", transcriptId: "transcript-1", startMs: 0, endMs: 1_000, text: "第一句", confidence: null, position: 0 },
    { id: "segment-2", transcriptId: "transcript-1", startMs: 1_000, endMs: 3_000, text: "第二句", confidence: null, position: 1 }
  ]).run();
}
