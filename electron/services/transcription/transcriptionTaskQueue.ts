import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type {
  StartTranscriptionInput,
  TranscriptionTaskSummary
} from "../../../src/shared/transcripts/types";
import type { AppDatabase } from "../../db/client";
import { mediaTasks } from "../../db/schema";

interface InternalTask extends TranscriptionTaskSummary {
  controller: AbortController;
}

interface TaskContext {
  signal: AbortSignal;
  taskId: string;
  update: (progress: number, message: string) => void;
}

export class TranscriptionTaskQueue {
  private readonly tasks = new Map<string, InternalTask>();
  private readonly listeners = new Set<(task: TranscriptionTaskSummary) => void>();

  constructor(private readonly database?: AppDatabase) {
    this.restoreTasks();
  }

  start(
    input: StartTranscriptionInput,
    executor: (context: TaskContext) => Promise<string>
  ): TranscriptionTaskSummary {
    const activeTask = [...this.tasks.values()].find(
      (task) =>
        task.projectId === input.projectId &&
        task.mediaAssetId === input.mediaAssetId &&
        (task.status === "queued" || task.status === "running")
    );
    if (activeTask) {
      throw new Error("该素材已有转写任务正在运行");
    }
    const timestamp = Date.now();
    const task: InternalTask = {
      id: randomUUID(),
      projectId: input.projectId,
      mediaAssetId: input.mediaAssetId,
      providerId: input.providerId,
      status: "queued",
      progress: 0,
      message: "等待转写",
      errorMessage: null,
      transcriptId: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      controller: new AbortController()
    };
    this.tasks.set(task.id, task);
    this.insertTask(task);
    this.emit(task);
    void this.run(task, executor);
    return toSummary(task);
  }

  cancel(taskId: string): TranscriptionTaskSummary {
    const task = this.requireTask(taskId);
    if (task.status === "queued" || task.status === "running") {
      task.controller.abort();
      this.update(task, { status: "cancelled", message: "已取消", errorMessage: null });
    }
    return toSummary(task);
  }

  cancelForMedia(projectId: string, mediaAssetId: string): TranscriptionTaskSummary[] {
    return [...this.tasks.values()]
      .filter(
        (task) =>
          task.projectId === projectId &&
          task.mediaAssetId === mediaAssetId &&
          (task.status === "queued" || task.status === "running")
      )
      .map((task) => this.cancel(task.id));
  }

  list(projectId: string): TranscriptionTaskSummary[] {
    return [...this.tasks.values()]
      .filter((task) => task.projectId === projectId)
      .map(toSummary);
  }

  subscribe(listener: (task: TranscriptionTaskSummary) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async run(
    task: InternalTask,
    executor: (context: TaskContext) => Promise<string>
  ): Promise<void> {
    this.update(task, { status: "running", progress: 5, message: "开始转写" });
    try {
      const transcriptId = await executor({
        signal: task.controller.signal,
        taskId: task.id,
        update: (progress, message) => {
          if (!task.controller.signal.aborted) this.update(task, { progress, message });
        }
      });
      if (!task.controller.signal.aborted) {
        this.update(task, {
          status: "succeeded",
          progress: 100,
          message: "字幕稿已生成",
          transcriptId
        });
      }
    } catch (error) {
      if (!task.controller.signal.aborted) {
        this.update(task, {
          status: "failed",
          message: "转写失败",
          errorMessage: error instanceof Error ? error.message : "转写任务失败"
        });
      }
    }
  }

  private update(task: InternalTask, patch: Partial<TranscriptionTaskSummary>): void {
    Object.assign(task, patch, { updatedAt: Date.now() });
    this.persistTask(task);
    this.emit(task);
  }

  private emit(task: InternalTask): void {
    const summary = toSummary(task);
    for (const listener of this.listeners) listener(summary);
  }

  private requireTask(taskId: string): InternalTask {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error("转写任务不存在");
    return task;
  }

  private restoreTasks(): void {
    const rows = this.database?.db
      .select()
      .from(mediaTasks)
      .where(eq(mediaTasks.taskType, "transcription"))
      .all() ?? [];
    for (const row of rows) {
      const interrupted = row.status === "queued" || row.status === "running";
      const task: InternalTask = {
        id: row.id,
        projectId: row.projectId,
        mediaAssetId: row.mediaAssetId,
        providerId: row.providerId ?? "local-whisper",
        status: interrupted ? "failed" : row.status,
        progress: row.progress,
        message: interrupted ? "应用重启，任务已中断" : row.message,
        errorMessage: interrupted ? "应用已重启，请重试本地转写" : row.errorMessage,
        transcriptId: row.resultId,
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

function toSummary(task: InternalTask): TranscriptionTaskSummary {
  const { controller: _controller, ...summary } = task;
  return summary;
}

function toRow(task: InternalTask): typeof mediaTasks.$inferInsert {
  return {
    id: task.id,
    projectId: task.projectId,
    mediaAssetId: task.mediaAssetId,
    taskType: "transcription",
    providerId: task.providerId,
    status: task.status,
    progress: task.progress,
    message: task.message,
    errorMessage: task.errorMessage,
    resultId: task.transcriptId,
    resultPath: null,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt
  };
}
