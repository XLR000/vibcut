import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { mediaAssets, projects, transcripts } from "../db/schema";
import type { TalkingHeadDetection } from "./skills/builtinTalkingHeadSkill";
import { SuggestionService } from "./suggestionService";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-suggestions-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  database.db.insert(projects).values({
    id: "project-1",
    name: "建议测试",
    projectPath: tempDir,
    settingsJson: "{}",
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null
  }).run();
  database.db.insert(mediaAssets).values({
    id: "video-1",
    projectId: "project-1",
    sourcePath: "/tmp/source.mp4",
    workingCopyPath: "/tmp/video.mp4",
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 1,
    durationMs: 10_000,
    resolutionJson: null,
    createdAt: 1
  }).run();
  database.db.insert(transcripts).values({
    id: "transcript-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    sourceAssetId: null,
    language: "zh",
    confidence: null,
    createdAt: 1,
    updatedAt: 1
  }).run();
});

afterEach(() => {
  database?.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("SuggestionService", () => {
  it("persists suggestions and accepts only low-risk items in bulk", () => {
    let index = 0;
    const service = new SuggestionService(database, () => 10, () => `id-${++index}`);
    const suggestions = service.replaceSuggestions({
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcriptId: "transcript-1",
      detections: [detection("pause", "low", true), detection("redundancy", "high", false)]
    });

    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]).toEqual(expect.objectContaining({ selected: true, status: "pending" }));

    const accepted = service.acceptLowRisk({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(accepted.find((item) => item.riskLevel === "low"))
      .toEqual(expect.objectContaining({ selected: true, status: "accepted" }));
    expect(accepted.find((item) => item.riskLevel === "high"))
      .toEqual(expect.objectContaining({ selected: false, status: "pending" }));
  });

  it("updates and deletes a project-owned suggestion", () => {
    let index = 0;
    const service = new SuggestionService(database, () => 20, () => `id-${++index}`);
    const [suggestion] = service.replaceSuggestions({
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcriptId: "transcript-1",
      detections: [detection("filler", "low", true)]
    });

    expect(service.updateSuggestion({
      projectId: "project-1",
      suggestionId: suggestion.id,
      action: "remove_phrase",
      status: "rejected"
    })).toEqual(expect.objectContaining({
      action: "remove_phrase",
      selected: false,
      status: "rejected"
    }));
    expect(() => service.deleteSuggestion({
      projectId: "other-project",
      suggestionId: suggestion.id
    })).toThrow("剪辑建议不存在");

    service.deleteSuggestion({ projectId: "project-1", suggestionId: suggestion.id });
    expect(service.listSuggestions({ projectId: "project-1", mediaAssetId: "video-1" }))
      .toHaveLength(0);
  });
});

function detection(
  kind: TalkingHeadDetection["kind"],
  riskLevel: TalkingHeadDetection["riskLevel"],
  selected: boolean
): TalkingHeadDetection {
  return {
    kind,
    startMs: kind === "pause" ? 1_000 : 2_000,
    endMs: kind === "pause" ? 1_800 : 2_400,
    text: kind,
    confidence: 0.9,
    metadata: {},
    action: kind === "pause" ? "remove_pause" : "remove_phrase",
    reason: "测试原因",
    riskLevel,
    selected
  };
}
