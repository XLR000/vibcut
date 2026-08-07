import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import type {
  CreateTranscriptFromSubtitleInput,
  GetTranscriptInput,
  TranscriptSegmentSummary,
  TranscriptSummary,
  UpdateTranscriptSegmentInput
} from "../../src/shared/transcripts/types";
import type { AppDatabase } from "../db/client";
import { mediaAssets, transcriptSegments, transcripts } from "../db/schema";
import { parseSubtitle } from "./subtitleParser";

export class TranscriptService {
  private readonly emitter = new EventEmitter();

  constructor(
    private readonly database: AppDatabase,
    private readonly now: () => number = Date.now,
    private readonly idFactory: () => string = randomUUID
  ) {}

  onReady(listener: (transcript: TranscriptSummary) => void): () => void {
    this.emitter.on("ready", listener);
    return () => this.emitter.off("ready", listener);
  }

  listContexts(): Array<{ projectId: string; mediaAssetId: string; transcriptId: string }> {
    return this.database.db.select({
      projectId: transcripts.projectId,
      mediaAssetId: transcripts.mediaAssetId,
      transcriptId: transcripts.id
    }).from(transcripts).all();
  }

  createFromSubtitle(input: CreateTranscriptFromSubtitleInput): TranscriptSummary {
    const subtitleAsset = this.database.db.select().from(mediaAssets)
      .where(and(eq(mediaAssets.id, input.subtitleAssetId), eq(mediaAssets.projectId, input.projectId)))
      .get();
    if (!subtitleAsset || subtitleAsset.fileType !== "subtitle") {
      throw new Error("项目中不存在该字幕素材");
    }
    const mediaAsset = this.database.db.select().from(mediaAssets)
      .where(and(eq(mediaAssets.id, input.mediaAssetId), eq(mediaAssets.projectId, input.projectId)))
      .get();
    if (!mediaAsset || mediaAsset.fileType !== "video") {
      throw new Error("字幕关联的视频素材不存在");
    }
    const extension = path.extname(subtitleAsset.workingCopyPath).toLowerCase();
    if (extension !== ".srt" && extension !== ".vtt") {
      throw new Error("仅支持 SRT 或 VTT 字幕");
    }
    const parsed = parseSubtitle(
      fs.readFileSync(subtitleAsset.workingCopyPath, "utf8"),
      extension.slice(1) as "srt" | "vtt"
    );
    const timestamp = this.now();
    const transcriptId = this.idFactory();

    this.database.db.transaction((transaction) => {
      transaction.delete(transcripts)
        .where(eq(transcripts.mediaAssetId, input.mediaAssetId))
        .run();
      transaction.insert(transcripts).values({
        id: transcriptId,
        projectId: input.projectId,
        mediaAssetId: input.mediaAssetId,
        sourceAssetId: subtitleAsset.id,
        language: null,
        confidence: null,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      parsed.forEach((segment, position) => {
        transaction.insert(transcriptSegments).values({
          id: this.idFactory(),
          transcriptId,
          ...segment,
          confidence: null,
          position
        }).run();
      });
    });
    return this.emitReady(this.requireTranscript(input));
  }

  createFromProvider(input: {
    projectId: string;
    mediaAssetId: string;
    language: string | null;
    segments: Array<{
      startMs: number;
      endMs: number;
      text: string;
      confidence: number | null;
    }>;
  }): TranscriptSummary {
    const mediaAsset = this.database.db.select().from(mediaAssets)
      .where(and(eq(mediaAssets.id, input.mediaAssetId), eq(mediaAssets.projectId, input.projectId)))
      .get();
    if (!mediaAsset || mediaAsset.fileType !== "video") throw new Error("转写视频素材不存在");
    if (input.segments.length === 0) throw new Error("转写结果没有字幕段");
    const importedTranscript = this.database.db
      .select()
      .from(transcripts)
      .where(eq(transcripts.mediaAssetId, input.mediaAssetId))
      .get();
    if (importedTranscript?.sourceAssetId) {
      return this.toSummary(importedTranscript);
    }
    const timestamp = this.now();
    const transcriptId = this.idFactory();
    this.database.db.transaction((transaction) => {
      transaction.delete(transcripts)
        .where(eq(transcripts.mediaAssetId, input.mediaAssetId))
        .run();
      transaction.insert(transcripts).values({
        id: transcriptId,
        projectId: input.projectId,
        mediaAssetId: input.mediaAssetId,
        sourceAssetId: null,
        language: input.language,
        confidence: null,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      input.segments.forEach((segment, position) => {
        if (segment.endMs <= segment.startMs || !segment.text.trim()) {
          throw new Error("转写字幕段无效");
        }
        transaction.insert(transcriptSegments).values({
          id: this.idFactory(),
          transcriptId,
          ...segment,
          text: segment.text.trim(),
          position
        }).run();
      });
    });
    return this.emitReady(this.requireTranscript(input));
  }

  getMediaTranscript(input: GetTranscriptInput): TranscriptSummary | null {
    const transcript = this.database.db.select().from(transcripts)
      .where(
        and(
          eq(transcripts.projectId, input.projectId),
          eq(transcripts.mediaAssetId, input.mediaAssetId)
        )
      )
      .get();
    return transcript ? this.toSummary(transcript) : null;
  }

  updateSegment(input: UpdateTranscriptSegmentInput): TranscriptSegmentSummary {
    const segment = this.database.db.select({
      segment: transcriptSegments,
      projectId: transcripts.projectId
    }).from(transcriptSegments)
      .innerJoin(transcripts, eq(transcriptSegments.transcriptId, transcripts.id))
      .where(eq(transcriptSegments.id, input.segmentId))
      .get();
    if (!segment || segment.projectId !== input.projectId) {
      throw new Error("字幕段不存在");
    }
    const text = input.text.trim();
    if (!text) {
      throw new Error("字幕文本不能为空");
    }
    const maxLength = /[\u3400-\u9FFF]/u.test(text) ? 80 : 160;
    if ([...text].length > maxLength) {
      throw new Error(`字幕文本不能超过 ${maxLength} 个字符`);
    }
    this.database.db.transaction((transaction) => {
      transaction.update(transcriptSegments).set({ text })
        .where(eq(transcriptSegments.id, input.segmentId)).run();
      transaction.update(transcripts).set({ updatedAt: this.now() })
        .where(eq(transcripts.id, segment.segment.transcriptId)).run();
    });
    return { ...segment.segment, text };
  }

  private requireTranscript(input: GetTranscriptInput): TranscriptSummary {
    const transcript = this.getMediaTranscript(input);
    if (!transcript) throw new Error("字幕稿创建失败");
    return transcript;
  }

  private emitReady(transcript: TranscriptSummary): TranscriptSummary {
    this.emitter.emit("ready", transcript);
    return transcript;
  }

  private toSummary(transcript: typeof transcripts.$inferSelect): TranscriptSummary {
    const segments = this.database.db.select().from(transcriptSegments)
      .where(eq(transcriptSegments.transcriptId, transcript.id))
      .orderBy(asc(transcriptSegments.position)).all();
    return { ...transcript, segments };
  }
}
