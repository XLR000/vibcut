import fs from "node:fs";
import path from "node:path";
import type { MediaTaskSummary, PrepareMediaInput } from "../../src/shared/media/types";
import { FfmpegService, removePartialOutput } from "./ffmpegService";
import { MediaImportService } from "./mediaImportService";
import { MediaTaskQueue } from "./mediaTaskQueue";
import { ProjectService } from "./projectService";

const DEFAULT_PREVIEW_TIMEOUT_MS = 3 * 60 * 1_000;

interface MediaTaskServiceOptions {
  timeoutMs?: number;
}

export class MediaTaskService {
  private readonly timeoutMs: number;

  constructor(
    private readonly queue: MediaTaskQueue,
    private readonly ffmpeg: FfmpegService,
    private readonly mediaImportService: MediaImportService,
    private readonly projectService: ProjectService,
    options: MediaTaskServiceOptions = {}
  ) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_PREVIEW_TIMEOUT_MS;
  }

  start(input: PrepareMediaInput): MediaTaskSummary {
    const asset = this.mediaImportService.getAsset(input);
    if (asset.fileType !== "video") {
      throw new Error("只有视频素材可以生成预览");
    }
    const project = this.projectService.getProject(input.projectId);
    const cacheDir = this.projectService.getWorkspacePaths(project.projectPath).cacheDir;

    return this.queue.start(input, async ({ signal, taskId, update }) => {
      const timeoutController = new AbortController();
      const timeout = setTimeout(
        () => timeoutController.abort(new Error("预览生成超时（3 分钟）")),
        this.timeoutMs
      );
      timeout.unref();
      const operationSignal = AbortSignal.any([signal, timeoutController.signal]);
      const audioPath = path.join(cacheDir, `${asset.id}.audio.wav`);
      const previewPath = path.join(cacheDir, `${asset.id}.preview.mp4`);
      const temporaryAudioPath = path.join(cacheDir, `${asset.id}.${taskId}.audio.tmp.wav`);
      const temporaryPreviewPath = path.join(cacheDir, `${asset.id}.${taskId}.preview.tmp.mp4`);
      fs.mkdirSync(cacheDir, { recursive: true });
      try {
        if (!input.force && fs.existsSync(audioPath) && fs.existsSync(previewPath)) {
          update(95, "复用已有预览");
          return {
            previewPath,
            previewUrl: `vibcut-media://preview/${encodeURIComponent(input.assetId)}`
          };
        }
        update(12, "读取媒体信息");
        await this.ffmpeg.probe(asset.workingCopyPath, operationSignal);
        update(28, "提取音频");
        await this.ffmpeg.extractAudio(
          asset.workingCopyPath,
          temporaryAudioPath,
          operationSignal
        );
        update(55, "生成代理预览");
        await this.ffmpeg.generatePreview(
          asset.workingCopyPath,
          temporaryPreviewPath,
          operationSignal
        );
        operationSignal.throwIfAborted();
        fs.renameSync(temporaryAudioPath, audioPath);
        fs.renameSync(temporaryPreviewPath, previewPath);
        return {
          previewPath,
          previewUrl: `vibcut-media://preview/${encodeURIComponent(input.assetId)}`
        };
      } catch (error) {
        removePartialOutput(temporaryAudioPath);
        removePartialOutput(temporaryPreviewPath);
        if (timeoutController.signal.aborted && !signal.aborted) {
          throw new Error("预览生成超时（3 分钟）");
        }
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  cancel(taskId: string): MediaTaskSummary {
    return this.queue.cancel(taskId);
  }

  list(projectId: string): MediaTaskSummary[] {
    return this.queue.list(projectId);
  }
}
