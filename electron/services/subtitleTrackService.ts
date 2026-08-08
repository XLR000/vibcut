import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type {
  GetSubtitleTrackInput,
  SubtitleCueSummary,
  SubtitleTrackSummary,
  UpdateSubtitleCueInput,
  UpdateSubtitleTrackInput
} from "../../src/shared/subtitles/types";
import type { AppDatabase } from "../db/client";
import {
  subtitleCues,
  subtitleTracks,
  transcriptSegments,
  transcripts,
  type SubtitleTrackRow
} from "../db/schema";

export class SubtitleTrackService {
  constructor(
    private readonly database: AppDatabase,
    private readonly now: () => number = Date.now,
    private readonly idFactory: () => string = randomUUID
  ) {}

  ensureDefault(input: GetSubtitleTrackInput): SubtitleTrackSummary | null {
    const transcript = this.database.db.select().from(transcripts).where(and(
      eq(transcripts.projectId, input.projectId),
      eq(transcripts.mediaAssetId, input.mediaAssetId)
    )).get();
    if (!transcript) return null;

    let track = this.database.db.select().from(subtitleTracks)
      .where(eq(subtitleTracks.mediaAssetId, input.mediaAssetId)).get();
    if (!track) {
      const timestamp = this.now();
      const id = this.idFactory();
      this.database.db.insert(subtitleTracks).values({
        id,
        projectId: input.projectId,
        mediaAssetId: input.mediaAssetId,
        transcriptId: transcript.id,
        enabled: 1,
        style: "basic",
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      track = this.database.db.select().from(subtitleTracks).where(eq(subtitleTracks.id, id)).get();
    }
    if (!track || track.projectId !== input.projectId || track.transcriptId !== transcript.id) {
      throw new Error("字幕轨与当前素材不匹配");
    }

    this.syncCues(track);
    return this.requireSummary(track.id);
  }

  getState(input: GetSubtitleTrackInput): SubtitleTrackSummary | null {
    return this.ensureDefault(input);
  }

  updateTrack(input: UpdateSubtitleTrackInput): SubtitleTrackSummary {
    const track = this.ensureDefault(input);
    if (!track) throw new Error("请先生成字幕稿");
    if (input.enabled === undefined && input.style === undefined) {
      throw new Error("没有可保存的字幕设置");
    }
    const timestamp = this.now();
    this.database.db.update(subtitleTracks).set({
      ...(input.enabled === undefined ? {} : { enabled: input.enabled ? 1 : 0 }),
      ...(input.style === undefined ? {} : { style: input.style }),
      updatedAt: timestamp
    }).where(eq(subtitleTracks.id, track.id)).run();
    return this.requireSummary(track.id);
  }

  updateCue(input: UpdateSubtitleCueInput): SubtitleTrackSummary {
    const owned = this.database.db.select({
      cue: subtitleCues,
      track: subtitleTracks
    }).from(subtitleCues)
      .innerJoin(subtitleTracks, eq(subtitleCues.trackId, subtitleTracks.id))
      .where(and(eq(subtitleCues.id, input.cueId), eq(subtitleTracks.projectId, input.projectId)))
      .get();
    if (!owned) throw new Error("字幕句不存在");
    if (input.text === undefined && input.hidden === undefined && !input.restoreOriginal) {
      throw new Error("没有可保存的字幕修改");
    }
    const text = input.restoreOriginal ? owned.cue.originalText : input.text?.trim();
    if (text !== undefined) validateText(text);
    const timestamp = this.now();
    this.database.db.transaction((transaction) => {
      transaction.update(subtitleCues).set({
        ...(text === undefined ? {} : { text }),
        ...(input.hidden === undefined ? {} : { hidden: input.hidden ? 1 : 0 }),
        updatedAt: timestamp
      }).where(eq(subtitleCues.id, input.cueId)).run();
      transaction.update(subtitleTracks).set({ updatedAt: timestamp })
        .where(eq(subtitleTracks.id, owned.track.id)).run();
    });
    return this.requireSummary(owned.track.id);
  }

  private syncCues(track: SubtitleTrackRow): void {
    const existing = new Set(
      this.database.db.select({ segmentId: subtitleCues.transcriptSegmentId })
        .from(subtitleCues).where(eq(subtitleCues.trackId, track.id)).all()
        .map((row) => row.segmentId)
    );
    const missing = this.database.db.select().from(transcriptSegments)
      .where(eq(transcriptSegments.transcriptId, track.transcriptId)).all()
      .filter((segment) => !existing.has(segment.id));
    if (missing.length === 0) return;
    const timestamp = this.now();
    this.database.db.transaction((transaction) => {
      missing.forEach((segment) => transaction.insert(subtitleCues).values({
        id: this.idFactory(),
        trackId: track.id,
        transcriptSegmentId: segment.id,
        text: segment.text,
        originalText: segment.text,
        hidden: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run());
      transaction.update(subtitleTracks).set({ updatedAt: timestamp })
        .where(eq(subtitleTracks.id, track.id)).run();
    });
  }

  private requireSummary(trackId: string): SubtitleTrackSummary {
    const track = this.database.db.select().from(subtitleTracks)
      .where(eq(subtitleTracks.id, trackId)).get();
    if (!track) throw new Error("字幕轨不存在");
    return this.toSummary(track);
  }

  private toSummary(track: SubtitleTrackRow): SubtitleTrackSummary {
    const cues: SubtitleCueSummary[] = this.database.db.select({
      cue: subtitleCues,
      segment: transcriptSegments
    }).from(subtitleCues)
      .innerJoin(transcriptSegments, eq(subtitleCues.transcriptSegmentId, transcriptSegments.id))
      .where(eq(subtitleCues.trackId, track.id))
      .orderBy(asc(transcriptSegments.position)).all()
      .map(({ cue, segment }) => ({
        id: cue.id,
        transcriptSegmentId: cue.transcriptSegmentId,
        text: cue.text,
        originalText: cue.originalText,
        startMs: segment.startMs,
        endMs: segment.endMs,
        confidence: segment.confidence,
        hidden: cue.hidden === 1
      }));
    return {
      id: track.id,
      projectId: track.projectId,
      mediaAssetId: track.mediaAssetId,
      transcriptId: track.transcriptId,
      enabled: track.enabled === 1,
      style: track.style,
      cues,
      updatedAt: track.updatedAt
    };
  }
}

function validateText(text: string): void {
  if (!text) throw new Error("字幕文本不能为空");
  const maxLength = /[\u3400-\u9FFF]/u.test(text) ? 80 : 160;
  if ([...text].length > maxLength) throw new Error(`字幕文本不能超过 ${maxLength} 个字符`);
}
