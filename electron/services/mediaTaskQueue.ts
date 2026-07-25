import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { MediaTaskSummary, PrepareMediaInput } from "../../src/shared/media/types";
import type { AppDatabase } from "../db/client";
import { mediaTasks } from "../db/schema";

interface InternalTask extends MediaTaskSummary {
  controller: AbortController;
  previewPath: string | null;
}

interface TaskExecutionContext {
  signal: AbortSignal;
  taskId: string;
  update: (progress: number, message: string) => void;
}

type TaskExecutor = (
  context: TaskExecutionContext
) => Promise<{ previewPath: string; previewUrl: string }>;

export class MediaTaskQueue {
  private readonly tasks = new Map<string, InternalTask>();
  private readonly listeners = new Set<(task: MediaTaskSummary) => void>();
  private readonly pending: Array<{ task: InternalTask; executor: TaskExecutor }> = [];
  private activeTaskId: string | null = null;

  constructor(private readonly database?: AppDatabase) {
    this.restoreTasks();
  }

  start(input: PrepareMediaInput, executor: TaskExecutor): MediaTaskSummary {
    const timestamp = Date.now();
    const task: InternalTask = {
      id: randomUUID(),
      projectId: input.projectId,
      assetId: input.assetId,
      type: "prepare-preview",
      status: "queued",
      progress: 0,
      message: "等待处理",
      errorMessage: null,
      previewUrl: null,
      previewPath: null,
      controller: new AbortController(),
      createdAt: timestamp,
      updatedAt: timestamp
    };
    this.tasks.set(task.id, task);
    this.insertTask(task);
    this.pending.push({ task, executor });
    this.emit(task);
    this.processNext();
    return toSummary(task);
  }

  cancel(taskId: string): MediaTaskSummary {
    const task = this.requireTask(taskId);
    if (task.status === "queued" || task.status === "running") {
      task.controller.abort();
      this.update(task, {
        status: "cancelled",
        message: "已取消",
        errorMessage: null
      });
    }
    return toSummary(task);
  }

  list(projectId: string): MediaTaskSummary[] {
    return [...this.tasks.values()]
      .filter((task) => task.projectId === projectId)
      .map(toSummary);
  }

  subscribe(listener: (task: MediaTaskSummary) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getPreviewPathForAsset(assetId: string): string | null {
    const task = [...this.tasks.values()]
      .filter((item) => item.assetId === assetId && item.status === "succeeded")
      .sort((left, right) => right.updatedAt - left.updatedAt)[0];
    return task?.previewPath ?? null;
  }

  private processNext(): void {
    if (this.activeTaskId) {
      return;
    }
    const next = this.pending.shift();
    if (!next) {
      return;
    }
    if (next.task.status === "cancelled") {
      this.processNext();
      return;
    }

    this.activeTaskId = next.task.id;
    void this.run(next.task, next.executor).finally(() => {
      this.activeTaskId = null;
      this.processNext();
    });
  }

  private async run(task: InternalTask, executor: TaskExecutor): Promise<void> {
    this.update(task, { status: "running", progress: 2, message: "开始处理" });
    try {
      const output = await executor({
        signal: task.controller.signal,
        taskId: task.id,
        update: (progress, message) => {
          if (!task.controller.signal.aborted) {
            this.update(task, { progress, message });
          }
        }
      });
      if (task.controller.signal.aborted) {
        return;
      }
      task.previewPath = output.previewPath;
      this.update(task, {
        status: "succeeded",
        progress: 100,
        message: "预览已就绪",
        previewUrl: output.previewUrl
      });
    } catch (error) {
      if (task.controller.signal.aborted) {
        return;
      }
      this.update(task, {
        status: "failed",
        message: "处理失败",
        errorMessage: error instanceof Error ? error.message : "媒体任务失败"
      });
    }
  }

  private update(task: InternalTask, patch: Partial<MediaTaskSummary>): void {
    Object.assign(task, patch, { updatedAt: Date.now() });
    this.persistTask(task);
    this.emit(task);
  }

  private emit(task: InternalTask): void {
    const summary = toSummary(task);
    for (const listener of this.listeners) {
      listener(summary);
    }
  }

  private requireTask(taskId: string): InternalTask {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error("媒体任务不存在");
    }
    return task;
  }

  private restoreTasks(): void {
    const rows = this.database?.db
      .select()
      .from(mediaTasks)
      .where(eq(mediaTasks.taskType, "prepare-preview"))
      .all() ?? [];
    for (const row of rows) {
      const interrupted = row.status === "queued" || row.status === "running";
      const task: InternalTask = {
        id: row.id,
        projectId: row.projectId,
        assetId: row.mediaAssetId,
        type: "prepare-preview",
        status: interrupted ? "failed" : row.status,
        progress: row.progress,
        message: interrupted ? "应用重启，任务已中断" : row.message,
        errorMessage: interrupted ? "应用已重启，请重试预览生成" : row.errorMessage,
        previewUrl:
          row.status === "succeeded" && row.resultPath
            ? `vibcut-media://preview/${encodeURIComponent(row.mediaAssetId)}`
            : null,
        previewPath: row.resultPath,
        createdAt: row.createdAt,
        updatedAt: interrupted ? Date.now() : row.updatedAt,
        controller: new AbortController()
      };
      this.tasks.set(task.id, task);
      if (interrupted) this.persistTask(task);
    }
  }

  private insertTask(task: InternalTask): void {
    this.database?.db.insert(mediaTasks).values(toRow(task)).run();
  }

  private persistTask(task: InternalTask): void {
    this.database?.db
      .update(mediaTasks)
      .set(toRow(task))
      .where(eq(mediaTasks.id, task.id))
      .run();
  }
}

function toSummary(task: InternalTask): MediaTaskSummary {
  const { controller: _controller, previewPath: _previewPath, ...summary } = task;
  return summary;
}

function toRow(task: InternalTask): typeof mediaTasks.$inferInsert {
  return {
    id: task.id,
    projectId: task.projectId,
    mediaAssetId: task.assetId,
    taskType: task.type,
    providerId: null,
    status: task.status,
    progress: task.progress,
    message: task.message,
    errorMessage: task.errorMessage,
    resultId: null,
    resultPath: task.previewPath,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt
  };
}
