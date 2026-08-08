import fs from "node:fs";
import path from "node:path";
import type {
  ExportJobActionInput,
  ExportJobSummary,
  ListExportJobsInput,
  StartExportInput
} from "../../../src/shared/export/types";
import type { CropSettingsService } from "../cropSettingsService";
import type { MediaImportService } from "../mediaImportService";
import type { TimelineService } from "../timelineService";
import type { ExportJobRepository } from "./exportJobRepository";
import type { ExportRenderer } from "./exportRenderer";
import { resolveExportDimensions } from "./exportPresets";
import {
  finalizeOutput,
  validateOutputPath,
  type TargetSafety
} from "./exportOutputSafety";
import { parseRenderSnapshot, serializeRenderSnapshot } from "./exportSnapshot";
export interface ExportServiceOptions {
  repository: ExportJobRepository;
  timelineService: Pick<TimelineService, "getState">;
  mediaImportService: Pick<MediaImportService, "getAsset">;
  cropSettingsService: Pick<CropSettingsService, "getState">;
  renderer: ExportRenderer;
  now?: () => number;
}

export class ExportService {
  private readonly active = new Map<string, AbortController>();
  private readonly targetSafety = new Map<string, TargetSafety>();
  private readonly listeners = new Set<(job: ExportJobSummary) => void>();
  private readonly now: () => number;

  constructor(private readonly options: ExportServiceOptions) {
    this.now = options.now ?? Date.now;
    options.repository.recoverInterrupted();
  }

  start(input: StartExportInput): ExportJobSummary {
    this.assertIdle();
    const context = this.requireContext(input.projectId, input.mediaAssetId);
    const target = validateOutputPath(
      input.outputPath,
      context.asset.sourcePath,
      context.asset.workingCopyPath,
      input.overwriteExisting ?? false
    );
    const dimensions = resolveExportDimensions({
      resolution: input.resolution,
      aspectRatio: input.aspectRatio,
      sourceWidth: context.asset.width,
      sourceHeight: context.asset.height,
      customWidth: input.customWidth,
      customHeight: input.customHeight
    });
    const crop = this.options.cropSettingsService.getState({
      projectId: input.projectId,
      mediaAssetId: input.mediaAssetId
    });
    const job = this.options.repository.create({
      projectId: input.projectId,
      mediaAssetId: input.mediaAssetId,
      timelineId: context.timeline.id,
      resolution: input.resolution,
      aspectRatio: input.aspectRatio,
      ...dimensions,
      includeSubtitles: input.includeSubtitles,
      outputPath: target.outputPath,
      renderSnapshotJson: serializeRenderSnapshot({
        timelineId: context.timeline.id,
        currentVersionId: context.timeline.currentVersionId,
        outputDurationMs: context.timeline.outputDurationMs,
        clips: context.timeline.clips,
        subtitles: context.timeline.subtitles,
        crop
      })
    });
    this.launch(job, target.safety);
    return job;
  }

  list(input: ListExportJobsInput): ExportJobSummary[] {
    return this.options.repository.list(input.projectId, input.mediaAssetId);
  }

  get(jobId: string): ExportJobSummary {
    return this.options.repository.get(jobId);
  }

  cancel(input: ExportJobActionInput): ExportJobSummary {
    const job = this.options.repository.get(input.jobId);
    if (job.status !== "queued" && job.status !== "running") return job;
    this.active.get(job.id)?.abort(new Error("导出已取消"));
    return job;
  }

  retry(input: ExportJobActionInput): ExportJobSummary {
    this.assertIdle();
    const job = this.options.repository.get(input.jobId);
    if (job.status !== "failed" && job.status !== "cancelled") {
      throw new Error("当前导出任务不能重试");
    }
    const context = this.requireContext(job.projectId, job.mediaAssetId);
    const target = validateOutputPath(
      job.outputPath,
      context.asset.sourcePath,
      context.asset.workingCopyPath,
      input.overwriteExisting ?? false
    );
    const queued = this.update(job.id, {
      status: "queued",
      progress: 0,
      phase: "preparing",
      message: "等待重试",
      errorMessage: null,
      elapsedMs: 0,
      estimatedRemainingMs: null,
      startedAt: null,
      completedAt: null
    });
    this.launch(queued, target.safety);
    return queued;
  }

  subscribe(listener: (job: ExportJobSummary) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private requireContext(projectId: string, mediaAssetId: string) {
    const asset = this.requireAsset(projectId, mediaAssetId);
    const timeline = this.options.timelineService.getState({ projectId, mediaAssetId });
    if (!timeline || timeline.clips.length === 0 || timeline.outputDurationMs <= 0) {
      throw new Error("时间线为空，无法导出");
    }
    return { asset, timeline };
  }

  private requireAsset(projectId: string, mediaAssetId: string) {
    const asset = this.options.mediaImportService.getAsset({ projectId, assetId: mediaAssetId });
    if (asset.fileType !== "video" || !asset.width || !asset.height) {
      throw new Error("视频素材尺寸无效，无法导出");
    }
    return { ...asset, width: asset.width, height: asset.height };
  }

  private launch(job: ExportJobSummary, safety: TargetSafety): void {
    const controller = new AbortController();
    this.active.set(job.id, controller);
    this.targetSafety.set(job.id, safety);
    queueMicrotask(() => void this.run(job.id, controller));
  }

  private assertIdle(): void {
    if (this.active.size > 0) throw new Error("已有导出任务正在进行");
  }

  private async run(jobId: string, controller: AbortController): Promise<void> {
    let tempOutputPath = "";
    let subtitlePath = "";
    try {
      if (controller.signal.aborted) throw controller.signal.reason;
      const job = this.options.repository.get(jobId);
      const safety = this.targetSafety.get(jobId);
      if (!safety) throw new Error("导出目标安全状态缺失，请重试");
      const asset = this.requireAsset(job.projectId, job.mediaAssetId);
      const snapshot = parseRenderSnapshot(this.options.repository.getRenderSnapshot(job.id));
      tempOutputPath = makeTempPath(job.outputPath, job.id, "tmp.mp4");
      subtitlePath = makeTempPath(job.outputPath, job.id, "srt");
      fs.rmSync(tempOutputPath, { force: true });
      if (job.includeSubtitles && snapshot.subtitles.length > 0) {
        fs.writeFileSync(subtitlePath, serializeSrt(snapshot.subtitles), "utf8");
      } else {
        subtitlePath = "";
      }
      this.update(job.id, {
        status: "running",
        phase: "rendering",
        message: "正在渲染视频",
        startedAt: this.now(),
        completedAt: null
      });
      await this.options.renderer.render({
        inputPath: asset.workingCopyPath,
        outputPath: tempOutputPath,
        clips: snapshot.clips,
        sourceWidth: asset.width,
        sourceHeight: asset.height,
        outputWidth: job.width,
        outputHeight: job.height,
        crop: snapshot.crop,
        subtitlePath: subtitlePath || undefined,
        durationMs: snapshot.outputDurationMs,
        signal: controller.signal,
        onProgress: (progress) => {
          if (controller.signal.aborted) return;
          this.update(job.id, {
            progress: progress.progress,
            elapsedMs: progress.elapsedMs,
            estimatedRemainingMs: progress.estimatedRemainingMs,
            message: "正在渲染视频"
          });
        }
      });
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!fs.existsSync(tempOutputPath)) throw new Error("渲染器未生成输出文件");
      this.update(job.id, {
        progress: 99,
        phase: "finalizing",
        message: "正在完成导出",
        estimatedRemainingMs: null
      });
      finalizeOutput({
        tempOutputPath,
        outputPath: job.outputPath,
        sourcePaths: [asset.sourcePath, asset.workingCopyPath],
        safety
      });
      tempOutputPath = "";
      this.update(job.id, {
        status: "succeeded",
        progress: 100,
        phase: "completed",
        message: "导出完成",
        errorMessage: null,
        estimatedRemainingMs: null,
        completedAt: this.now()
      });
    } catch (error) {
      const cancelled = controller.signal.aborted;
      if (tempOutputPath) {
        fs.rmSync(tempOutputPath, { force: true });
        tempOutputPath = "";
      }
      if (subtitlePath) {
        fs.rmSync(subtitlePath, { force: true });
        subtitlePath = "";
      }
      const current = this.options.repository.get(jobId);
      if (current.status !== "cancelled" || !cancelled) {
        this.update(jobId, {
          status: cancelled ? "cancelled" : "failed",
          message: cancelled ? "导出已取消" : "导出失败",
          errorMessage: cancelled ? null : toErrorMessage(error),
          estimatedRemainingMs: null,
          completedAt: this.now()
        });
      }
    } finally {
      if (tempOutputPath) fs.rmSync(tempOutputPath, { force: true });
      if (subtitlePath) fs.rmSync(subtitlePath, { force: true });
      this.active.delete(jobId);
      this.targetSafety.delete(jobId);
    }
  }

  private update(jobId: string, changes: Parameters<ExportJobRepository["update"]>[1]): ExportJobSummary {
    const job = this.options.repository.update(jobId, changes);
    this.listeners.forEach((listener) => listener(job));
    return job;
  }
}

function makeTempPath(outputPath: string, jobId: string, suffix: string): string {
  const extension = path.extname(outputPath);
  const stem = path.basename(outputPath, extension);
  return path.join(path.dirname(outputPath), `.${stem}.vibcut-${jobId}.${suffix}`);
}

function serializeSrt(cues: Array<{
  outputStartMs: number;
  outputEndMs: number;
  text: string;
}>): string {
  return cues.map((cue, index) => [
    String(index + 1),
    `${formatSrtTime(cue.outputStartMs)} --> ${formatSrtTime(cue.outputEndMs)}`,
    cue.text.replaceAll("\r\n", "\n").trim(),
    ""
  ].join("\n")).join("\n");
}

function formatSrtTime(milliseconds: number): string {
  const value = Math.max(0, Math.round(milliseconds));
  const hours = Math.floor(value / 3_600_000);
  const minutes = Math.floor(value % 3_600_000 / 60_000);
  const seconds = Math.floor(value % 60_000 / 1_000);
  const millis = value % 1_000;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(millis, 3)}`;
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, "0");
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "未知导出错误";
}
