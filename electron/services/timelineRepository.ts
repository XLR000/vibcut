import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, lt } from "drizzle-orm";
import type { TimelineClipSummary, TimelineOperation } from "../../src/shared/timeline/types";
import type { AppDatabase } from "../db/client";
import {
  editVersions,
  timelineClips,
  timelines,
  type TimelineRow
} from "../db/schema";
import { parseTimelineSnapshot, serializeTimelineSnapshot } from "./timelineProjection";

const MAX_EDIT_VERSIONS = 20;

export class TimelineRepository {
  constructor(
    private readonly database: AppDatabase,
    private readonly now: () => number = Date.now,
    private readonly idFactory: () => string = randomUUID
  ) {}

  find(projectId: string, mediaAssetId: string): TimelineRow | null {
    return this.database.db.select().from(timelines).where(and(
      eq(timelines.projectId, projectId),
      eq(timelines.mediaAssetId, mediaAssetId)
    )).get() ?? null;
  }

  requireOwned(projectId: string, timelineId: string): TimelineRow {
    const timeline = this.database.db.select().from(timelines).where(and(
      eq(timelines.id, timelineId),
      eq(timelines.projectId, projectId)
    )).get();
    if (!timeline) throw new Error("时间线不存在");
    return timeline;
  }

  listClips(timelineId: string): TimelineClipSummary[] {
    return this.database.db.select().from(timelineClips)
      .where(eq(timelineClips.timelineId, timelineId))
      .orderBy(asc(timelineClips.position)).all()
      .map(({ createdAt: _createdAt, updatedAt: _updatedAt, ...clip }) => clip);
  }

  commit(input: {
    timeline: TimelineRow | null;
    projectId: string;
    mediaAssetId: string;
    sourceDurationMs: number;
    baselineClips?: TimelineClipSummary[];
    clips: TimelineClipSummary[];
    operation: TimelineOperation;
  }): TimelineRow {
    const timestamp = this.now();
    const timelineId = input.timeline?.id ?? input.clips[0]?.timelineId ?? this.idFactory();
    const currentVersion = input.timeline?.currentVersionId
      ? this.database.db.select().from(editVersions)
        .where(eq(editVersions.id, input.timeline.currentVersionId)).get()
      : null;
    const sequence = (currentVersion?.sequence ?? 0) + 1;
    const versionId = this.idFactory();
    const clips = input.clips.map((clip) => ({ ...clip, timelineId }));
    const baselineClips = input.baselineClips?.map((clip) => ({ ...clip, timelineId }));

    this.database.db.transaction((transaction) => {
      if (!input.timeline) {
        transaction.insert(timelines).values({
          id: timelineId,
          projectId: input.projectId,
          mediaAssetId: input.mediaAssetId,
          sourceDurationMs: input.sourceDurationMs,
          currentVersionId: versionId,
          createdAt: timestamp,
          updatedAt: timestamp
        }).run();
        if (baselineClips) {
          transaction.insert(editVersions).values({
            id: this.idFactory(),
            timelineId,
            sequence: 0,
            operation: "initial_state",
            snapshotJson: serializeTimelineSnapshot(baselineClips),
            createdAt: timestamp,
            updatedAt: timestamp
          }).run();
        }
      } else {
        transaction.delete(editVersions).where(and(
          eq(editVersions.timelineId, timelineId),
          gt(editVersions.sequence, currentVersion?.sequence ?? 0)
        )).run();
        transaction.update(timelines).set({
          sourceDurationMs: input.sourceDurationMs,
          currentVersionId: versionId,
          updatedAt: timestamp
        }).where(eq(timelines.id, timelineId)).run();
      }
      transaction.insert(editVersions).values({
        id: versionId,
        timelineId,
        sequence,
        operation: input.operation,
        snapshotJson: serializeTimelineSnapshot(clips),
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      replaceClips(transaction, timelineId, clips, timestamp);
      const stale = transaction.select({ id: editVersions.id }).from(editVersions)
        .where(eq(editVersions.timelineId, timelineId))
        .orderBy(desc(editVersions.sequence)).all().slice(MAX_EDIT_VERSIONS);
      stale.forEach((version) => {
        transaction.delete(editVersions).where(eq(editVersions.id, version.id)).run();
      });
    });
    return this.requireOwned(input.projectId, timelineId);
  }

  move(projectId: string, timelineId: string, direction: "undo" | "redo"): TimelineRow {
    const timeline = this.requireOwned(projectId, timelineId);
    const current = timeline.currentVersionId
      ? this.database.db.select().from(editVersions)
        .where(eq(editVersions.id, timeline.currentVersionId)).get()
      : null;
    if (!current) throw new Error("当前时间线版本不存在");
    const comparison = direction === "undo"
      ? lt(editVersions.sequence, current.sequence)
      : gt(editVersions.sequence, current.sequence);
    const target = this.database.db.select().from(editVersions).where(and(
      eq(editVersions.timelineId, timelineId),
      comparison
    )).orderBy(direction === "undo" ? desc(editVersions.sequence) : asc(editVersions.sequence)).get();
    if (!target) throw new Error(direction === "undo" ? "没有可撤销的操作" : "没有可重做的操作");
    const clips = parseTimelineSnapshot(target.snapshotJson);
    const timestamp = this.now();
    this.database.db.transaction((transaction) => {
      transaction.update(timelines).set({
        currentVersionId: target.id,
        updatedAt: timestamp
      }).where(eq(timelines.id, timelineId)).run();
      replaceClips(transaction, timelineId, clips, timestamp);
    });
    return this.requireOwned(projectId, timelineId);
  }

  historyFlags(timeline: TimelineRow): { canUndo: boolean; canRedo: boolean } {
    const current = timeline.currentVersionId
      ? this.database.db.select().from(editVersions)
        .where(eq(editVersions.id, timeline.currentVersionId)).get()
      : null;
    if (!current) return { canUndo: false, canRedo: false };
    const previous = this.database.db.select({ id: editVersions.id }).from(editVersions).where(and(
      eq(editVersions.timelineId, timeline.id),
      lt(editVersions.sequence, current.sequence)
    )).get();
    const next = this.database.db.select({ id: editVersions.id }).from(editVersions).where(and(
      eq(editVersions.timelineId, timeline.id),
      gt(editVersions.sequence, current.sequence)
    )).get();
    return { canUndo: Boolean(previous), canRedo: Boolean(next) };
  }
}

function replaceClips(
  transaction: Pick<AppDatabase["db"], "delete" | "insert">,
  timelineId: string,
  clips: TimelineClipSummary[],
  timestamp: number
): void {
  transaction.delete(timelineClips).where(eq(timelineClips.timelineId, timelineId)).run();
  clips.forEach((clip) => transaction.insert(timelineClips).values({
    ...clip,
    timelineId,
    createdAt: timestamp,
    updatedAt: timestamp
  }).run());
}
