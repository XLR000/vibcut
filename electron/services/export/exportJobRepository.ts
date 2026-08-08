import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import type {
  CreateExportJobInput,
  ExportJobSummary,
  ExportPhase,
  ExportStatus
} from "../../../src/shared/export/types";
import type { AppDatabase } from "../../db/client";
import { exportJobs, type ExportJobRow } from "../../db/schema";

type ExportJobUpdate = Partial<Pick<
  ExportJobSummary,
  "status" | "progress" | "phase" | "message" | "errorMessage" | "elapsedMs" |
  "estimatedRemainingMs" | "startedAt" | "completedAt"
>>;

export class ExportJobRepository {
  constructor(
    private readonly database: AppDatabase,
    private readonly now: () => number = Date.now,
    private readonly idFactory: () => string = randomUUID
  ) {}

  create(input: CreateExportJobInput & { renderSnapshotJson: string }): ExportJobSummary {
    const timestamp = this.now();
    const id = this.idFactory();
    this.database.db.insert(exportJobs).values({
      id,
      ...input,
      includeSubtitles: input.includeSubtitles ? 1 : 0,
      status: "queued",
      progress: 0,
      phase: "preparing",
      message: "等待导出",
      errorMessage: null,
      elapsedMs: 0,
      estimatedRemainingMs: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      startedAt: null,
      completedAt: null
    }).run();
    return this.get(id);
  }

  update(id: string, changes: ExportJobUpdate): ExportJobSummary {
    const result = this.database.db.update(exportJobs).set({
      ...changes,
      updatedAt: this.now()
    }).where(eq(exportJobs.id, id)).run();
    if (result.changes === 0) throw new Error("导出任务不存在");
    return this.get(id);
  }

  get(id: string): ExportJobSummary {
    const row = this.database.db.select().from(exportJobs).where(eq(exportJobs.id, id)).get();
    if (!row) throw new Error("导出任务不存在");
    return toSummary(row);
  }

  getRenderSnapshot(id: string): string {
    const row = this.database.db.select({ value: exportJobs.renderSnapshotJson })
      .from(exportJobs).where(eq(exportJobs.id, id)).get();
    if (!row) throw new Error("导出任务不存在");
    return row.value;
  }

  list(projectId: string, mediaAssetId: string): ExportJobSummary[] {
    return this.database.db.select().from(exportJobs).where(and(
      eq(exportJobs.projectId, projectId),
      eq(exportJobs.mediaAssetId, mediaAssetId)
    )).orderBy(desc(exportJobs.updatedAt)).all().map(toSummary);
  }

  recoverInterrupted(): number {
    const timestamp = this.now();
    const result = this.database.db.update(exportJobs).set({
      status: "failed",
      message: "导出已中断",
      errorMessage: "上次导出被应用退出中断，请重试",
      estimatedRemainingMs: null,
      updatedAt: timestamp,
      completedAt: timestamp
    }).where(inArray(exportJobs.status, ["queued", "running"])).run();
    return result.changes;
  }
}

function toSummary(row: ExportJobRow): ExportJobSummary {
  const { renderSnapshotJson: _renderSnapshotJson, ...summary } = row;
  return {
    ...summary,
    status: row.status as ExportStatus,
    phase: row.phase as ExportPhase,
    includeSubtitles: row.includeSubtitles === 1
  };
}
