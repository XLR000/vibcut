import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { spawn } from "node:child_process";
import type { BuildExportCommandInput } from "./exportCommand";
import { buildExportCommand, parseExportProgress } from "./exportCommand";

export interface ExportRenderProgress {
  progress: number;
  elapsedMs: number;
  estimatedRemainingMs: number | null;
}

export interface ExportRenderRequest extends BuildExportCommandInput {
  durationMs: number;
  signal: AbortSignal;
  onProgress: (progress: ExportRenderProgress) => void;
}

export interface ExportRenderer {
  render(input: ExportRenderRequest): Promise<void>;
}

export class FfmpegExportRenderer implements ExportRenderer {
  constructor(private readonly ffmpegPath = process.env.VIBCUT_FFMPEG_PATH ?? ffmpegInstaller.path) {}

  render(input: ExportRenderRequest): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.ffmpegPath, buildExportCommand(input), {
        stdio: ["ignore", "pipe", "pipe"]
      });
      const startedAt = Date.now();
      let stdoutBuffer = "";
      let stderr = "";
      let forceKillTimer: ReturnType<typeof setTimeout> | null = null;

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdoutBuffer += chunk;
        const lines = stdoutBuffer.split(/\r?\n/);
        stdoutBuffer = lines.pop() ?? "";
        lines.forEach((line) => {
          const elapsedMs = Date.now() - startedAt;
          const progress = parseExportProgress(line, input.durationMs, elapsedMs);
          if (progress) input.onProgress({ ...progress, elapsedMs });
        });
      });
      child.stderr.on("data", (chunk: string) => {
        stderr = `${stderr}${chunk}`.slice(-16_000);
      });

      const cleanup = () => {
        input.signal.removeEventListener("abort", abort);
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
        if (input.signal.aborted) {
          reject(input.signal.reason instanceof Error ? input.signal.reason : new Error("导出已取消"));
          return;
        }
        if (code !== 0) {
          const message = stderr.trim().split("\n").filter(Boolean).slice(-4).join(" ");
          reject(new Error(message || "FFmpeg 导出失败"));
          return;
        }
        resolve();
      };

      child.once("error", onError);
      child.once("close", onClose);
      input.signal.addEventListener("abort", abort, { once: true });
      if (input.signal.aborted) abort();
    });
  }
}
