import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import ffprobeInstaller from "@ffprobe-installer/ffprobe";
import { spawn } from "node:child_process";
import fs from "node:fs";
import type { MediaMetadata } from "../../src/shared/media/types";

interface FfprobeOutput {
  format?: { duration?: string };
  streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
}

export interface FfmpegServiceOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
}

export class FfmpegService {
  private readonly ffmpegPath: string;
  private readonly ffprobePath: string;

  constructor(options: FfmpegServiceOptions = {}) {
    this.ffmpegPath =
      options.ffmpegPath ?? process.env.VIBCUT_FFMPEG_PATH ?? ffmpegInstaller.path;
    this.ffprobePath =
      options.ffprobePath ?? process.env.VIBCUT_FFPROBE_PATH ?? ffprobeInstaller.path;
  }

  async probe(inputPath: string, signal?: AbortSignal): Promise<MediaMetadata> {
    const output = await runCommand(
      this.ffprobePath,
      [
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        inputPath
      ],
      signal
    );
    const parsed = JSON.parse(output) as FfprobeOutput;
    const videoStream = parsed.streams?.find((stream) => stream.codec_type === "video");
    const durationSeconds = Number.parseFloat(parsed.format?.duration ?? "");

    if (!Number.isFinite(durationSeconds) || durationSeconds < 0) {
      throw new Error("无法读取媒体时长");
    }

    return {
      durationMs: Math.round(durationSeconds * 1_000),
      width: videoStream?.width ?? null,
      height: videoStream?.height ?? null
    };
  }

  async extractAudio(inputPath: string, outputPath: string, signal?: AbortSignal): Promise<void> {
    await runCommand(
      this.ffmpegPath,
      ["-y", "-i", inputPath, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", outputPath],
      signal
    );
  }

  async generatePreview(
    inputPath: string,
    outputPath: string,
    signal?: AbortSignal
  ): Promise<void> {
    await runCommand(
      this.ffmpegPath,
      [
        "-y",
        "-i",
        inputPath,
        "-vf",
        "scale='min(1280,iw)':-2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        outputPath
      ],
      signal
    );
  }
}

function runCommand(command: string, args: string[], signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let forceKillTimer: ReturnType<typeof setTimeout> | null = null;

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr = `${stderr}${chunk}`.slice(-8_000);
    });

    const cleanup = () => {
      signal?.removeEventListener("abort", abort);
      child.removeListener("error", onError);
      child.removeListener("close", onClose);
      if (forceKillTimer) clearTimeout(forceKillTimer);
    };
    const abort = () => {
      child.kill("SIGTERM");
      forceKillTimer = setTimeout(() => child.kill("SIGKILL"), 2_000);
      forceKillTimer.unref();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onClose = (code: number | null) => {
      cleanup();
      if (signal?.aborted) {
        reject(
          signal.reason instanceof Error && signal.reason.name !== "AbortError"
            ? signal.reason
            : new Error("媒体任务已取消")
        );
        return;
      }

      if (code !== 0) {
        reject(new Error(getCommandError(stderr)));
        return;
      }

      resolve(stdout);
    };

    child.once("error", onError);
    child.once("close", onClose);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}

function getCommandError(stderr: string): string {
  const message = stderr.trim().split("\n").filter(Boolean).slice(-3).join(" ");
  return message || "FFmpeg 执行失败";
}

export function removePartialOutput(outputPath: string): void {
  fs.rmSync(outputPath, { force: true });
}
