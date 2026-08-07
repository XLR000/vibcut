import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { MediaImportService } from "./mediaImportService";
import { ProjectService } from "./projectService";
import { TranscriptService } from "./transcriptService";

let tempDir: string;
let database: AppDatabase;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-transcript-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
});

afterEach(() => {
  database?.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("TranscriptService", () => {
  it("creates a persistent transcript from SRT and edits one segment", async () => {
    let index = 0;
    const projects = new ProjectService({
      appDataDir: tempDir,
      database,
      idFactory: () => `project-${++index}`
    });
    const media = new MediaImportService({
      database,
      projectService: projects,
      idFactory: () => `asset-${++index}`
    });
    const project = projects.createProject({ name: "Transcript" });
    const videoPath = path.join(tempDir, "video.mp4");
    const subtitlePath = path.join(tempDir, "captions.srt");
    fs.writeFileSync(videoPath, "video", "utf8");
    fs.writeFileSync(
      subtitlePath,
      "1\n00:00:00,000 --> 00:00:01,500\n你好\n\n2\n00:00:01,500 --> 00:00:03,000\n世界",
      "utf8"
    );
    const [video, subtitle] = await media.importFiles({
      projectId: project.id,
      filePaths: [videoPath, subtitlePath]
    });
    const service = new TranscriptService(database, () => 10, () => `transcript-${++index}`);
    const onReady = vi.fn();
    service.onReady(onReady);

    expect(() =>
      service.createFromSubtitle({
        projectId: project.id,
        subtitleAssetId: subtitle.id,
        mediaAssetId: subtitle.id
      })
    ).toThrow("字幕关联的视频素材不存在");

    const transcript = service.createFromSubtitle({
      projectId: project.id,
      subtitleAssetId: subtitle.id,
      mediaAssetId: video.id
    });
    const updated = service.updateSegment({
      projectId: project.id,
      segmentId: transcript.segments[0].id,
      text: "你好，VibCut"
    });

    expect(transcript.segments).toHaveLength(2);
    expect(onReady).toHaveBeenCalledWith(expect.objectContaining({ id: transcript.id }));
    expect(updated.text).toBe("你好，VibCut");
    expect(
      service.getMediaTranscript({ projectId: project.id, mediaAssetId: video.id })
        ?.segments[0].text
    ).toBe("你好，VibCut");
    expect(() =>
      service.updateSegment({
        projectId: project.id,
        segmentId: transcript.segments[0].id,
        text: "中".repeat(81)
      })
    ).toThrow("字幕文本不能超过 80 个字符");
    expect(() =>
      service.updateSegment({
        projectId: project.id,
        segmentId: transcript.segments[0].id,
        text: "a".repeat(161)
      })
    ).toThrow("字幕文本不能超过 160 个字符");

    const providerResult = service.createFromProvider({
      projectId: project.id,
      mediaAssetId: video.id,
      language: "zh",
      segments: [
        {
          startMs: 0,
          endMs: 500,
          text: "不应覆盖导入字幕",
          confidence: 0.9
        }
      ]
    });
    expect(providerResult.id).toBe(transcript.id);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(providerResult.segments.map((segment) => segment.text)).toEqual([
      "你好，VibCut",
      "世界"
    ]);
  });

  it("keeps one independent transcript for each video asset", async () => {
    let index = 0;
    const projects = new ProjectService({
      appDataDir: tempDir,
      database,
      idFactory: () => `project-${++index}`
    });
    const media = new MediaImportService({
      database,
      projectService: projects,
      idFactory: () => `asset-${++index}`
    });
    const project = projects.createProject({ name: "Multiple videos" });
    const paths = ["first.mp4", "first.srt", "second.mp4", "second.srt"].map((name) =>
      path.join(tempDir, name)
    );
    fs.writeFileSync(paths[0], "video one");
    fs.writeFileSync(paths[1], "1\n00:00:00,000 --> 00:00:01,000\n第一条");
    fs.writeFileSync(paths[2], "video two");
    fs.writeFileSync(paths[3], "1\n00:00:00,000 --> 00:00:01,000\n第二条");
    const [firstVideo, firstSubtitle, secondVideo, secondSubtitle] =
      await media.importFiles({ projectId: project.id, filePaths: paths });
    const service = new TranscriptService(database);

    const first = service.createFromSubtitle({
      projectId: project.id,
      subtitleAssetId: firstSubtitle.id,
      mediaAssetId: firstVideo.id
    });
    const second = service.createFromSubtitle({
      projectId: project.id,
      subtitleAssetId: secondSubtitle.id,
      mediaAssetId: secondVideo.id
    });

    expect(first.id).not.toBe(second.id);
    expect(
      service.getMediaTranscript({
        projectId: project.id,
        mediaAssetId: firstVideo.id
      })?.segments[0].text
    ).toBe("第一条");
    expect(
      service.getMediaTranscript({
        projectId: project.id,
        mediaAssetId: secondVideo.id
      })?.segments[0].text
    ).toBe("第二条");
  });
});
