import fs from "node:fs";
import path from "node:path";
import type {
  StartTranscriptionInput,
  TranscriptionTaskSummary
} from "../../../src/shared/transcripts/types";
import { FfmpegService } from "../ffmpegService";
import { MediaImportService } from "../mediaImportService";
import { ProjectService } from "../projectService";
import { TranscriptService } from "../transcriptService";
import { assertProviderPermission, type TranscriptionProvider } from "./transcriptionProvider";
import { TranscriptionTaskQueue } from "./transcriptionTaskQueue";

const DEFAULT_TRANSCRIPTION_TIMEOUT_MS = 15 * 60 * 1_000;

interface TranscriptionServiceOptions {
  timeoutMs?: number;
}

export class TranscriptionService {
  private readonly providers: Map<string, TranscriptionProvider>;
  private readonly timeoutMs: number;

  constructor(
    private readonly queue: TranscriptionTaskQueue,
    private readonly ffmpeg: FfmpegService,
    private readonly media: MediaImportService,
    private readonly projects: ProjectService,
    private readonly transcripts: TranscriptService,
    providers: TranscriptionProvider[],
    options: TranscriptionServiceOptions = {}
  ) {
    this.providers = new Map(providers.map((provider) => [provider.id, provider]));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TRANSCRIPTION_TIMEOUT_MS;
  }

  start(input: StartTranscriptionInput): TranscriptionTaskSummary {
    const asset = this.media.getAsset({
      projectId: input.projectId,
      assetId: input.mediaAssetId
    });
    if (asset.fileType !== "video") throw new Error("只有视频素材可以转写");
    const provider = this.providers.get(input.providerId);
    if (!provider) throw new Error("转写 Provider 不可用");
    assertProviderPermission(provider, {
      audioPath: "",
      cloudConsent: input.cloudConsent
    });
    const project = this.projects.getProject(input.projectId);
    if (provider.mode === "cloud" && !project.settings.cloudAiEnabled) {
      throw new Error("当前项目已关闭云 AI，未发送音频");
    }
    const audioPath = path.join(
      this.projects.getWorkspacePaths(project.projectPath).cacheDir,
      `${asset.id}.audio.wav`
    );

    return this.queue.start(input, async ({ signal, taskId, update }) => {
      const timeoutController = new AbortController();
      const timeout = setTimeout(
        () => timeoutController.abort(new Error("转写超时（15 分钟）")),
        this.timeoutMs
      );
      timeout.unref();
      const operationSignal = AbortSignal.any([signal, timeoutController.signal]);

      try {
        if (!fs.existsSync(audioPath)) {
          const temporaryAudioPath = path.join(
            path.dirname(audioPath),
            `${asset.id}.${taskId}.transcription.tmp.wav`
          );
          update(15, "提取转写音频");
          try {
            await abortable(
              this.ffmpeg.extractAudio(
                asset.workingCopyPath,
                temporaryAudioPath,
                operationSignal
              ),
              operationSignal
            );
            operationSignal.throwIfAborted();
            fs.renameSync(temporaryAudioPath, audioPath);
          } catch (error) {
            fs.rmSync(temporaryAudioPath, { force: true });
            throw error;
          }
        }
        update(35, provider.mode === "cloud" ? "上传音频并转写" : "本地转写");
        const result = await abortable(
          provider.transcribe(
            { audioPath, cloudConsent: input.cloudConsent },
            operationSignal
          ),
          operationSignal
        );
        operationSignal.throwIfAborted();
        update(85, "保存字幕稿");
        const segments = result.segments.flatMap((segment) => {
          const startMs = Math.max(0, segment.startMs);
          const endMs =
            asset.durationMs === null ? segment.endMs : Math.min(segment.endMs, asset.durationMs);
          return endMs > startMs ? [{ ...segment, startMs, endMs }] : [];
        });
        return this.transcripts.createFromProvider({
          projectId: input.projectId,
          mediaAssetId: input.mediaAssetId,
          language: result.language,
          segments
        }).id;
      } catch (error) {
        if (timeoutController.signal.aborted && !signal.aborted) {
          throw new Error("转写超时（15 分钟）");
        }
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  cancel(taskId: string): TranscriptionTaskSummary {
    return this.queue.cancel(taskId);
  }

  cancelForMedia(projectId: string, mediaAssetId: string): TranscriptionTaskSummary[] {
    return this.queue.cancelForMedia(projectId, mediaAssetId);
  }

  list(projectId: string): TranscriptionTaskSummary[] {
    return this.queue.list(projectId);
  }
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(toAbortError(signal.reason));
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(toAbortError(signal.reason));
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        cleanup();
        reject(error);
      }
    );
  });
}

function toAbortError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error("转写已取消");
}
