import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  TranscriptionProvider,
  TranscriptionProviderResult,
  TranscriptionRequest
} from "./transcriptionProvider";

interface LocalWhisperProviderOptions {
  executablePath: string;
  modelPath: string;
  fallback?: TranscriptionProvider;
  run?: WhisperRunner;
}

type WhisperRunner = (
  executablePath: string,
  args: string[],
  signal?: AbortSignal
) => Promise<void>;

export class LocalWhisperProvider implements TranscriptionProvider {
  readonly id = "local-whisper";
  readonly mode = "local" as const;
  readonly transmittedData = [] as const;

  private readonly executablePath: string;
  private readonly modelPath: string;
  private readonly fallback?: TranscriptionProvider;
  private readonly run: WhisperRunner;

  constructor(options: LocalWhisperProviderOptions) {
    this.executablePath = options.executablePath;
    this.modelPath = options.modelPath;
    this.fallback = options.fallback;
    this.run = options.run ?? runWhisperProcess;
  }

  async transcribe(
    request: TranscriptionRequest,
    signal?: AbortSignal
  ): Promise<TranscriptionProviderResult> {
    if (!fs.existsSync(this.executablePath) || !fs.existsSync(this.modelPath)) {
      if (this.fallback) return this.fallback.transcribe(request, signal);
      throw new Error("本地 Whisper 运行时不可用");
    }
    signal?.throwIfAborted();

    const outputBase = path.join(os.tmpdir(), `vibcut-whisper-${randomUUID()}`);
    const outputPath = `${outputBase}.json`;
    try {
      await this.run(
        this.executablePath,
        [
          "--model",
          this.modelPath,
          "--file",
          request.audioPath,
          "--language",
          request.language ?? "auto",
          "--output-json-full",
          "--output-file",
          outputBase
        ],
        signal
      );
      signal?.throwIfAborted();
      return parseWhisperJson(fs.readFileSync(outputPath, "utf8"));
    } finally {
      fs.rmSync(outputPath, { force: true });
    }
  }
}

export function parseWhisperJson(content: string): TranscriptionProviderResult {
  const parsed = JSON.parse(content) as {
    result?: { language?: unknown };
    transcription?: unknown;
  };
  if (!Array.isArray(parsed.transcription)) {
    throw new Error("本地 Whisper 返回了无效的转写结果");
  }

  const segments = parsed.transcription.flatMap((item, index) => {
    const segment = item as {
      offsets?: { from?: unknown; to?: unknown };
      text?: unknown;
      tokens?: unknown;
    };
    const startMs = segment.offsets?.from;
    const endMs = segment.offsets?.to;
    const text = typeof segment.text === "string" ? segment.text.trim() : "";
    if (
      typeof startMs !== "number" ||
      typeof endMs !== "number" ||
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < 0 ||
      endMs <= startMs ||
      !text
    ) {
      throw new Error(`本地 Whisper 返回了无效的第 ${index + 1} 个字幕片段`);
    }
    return splitSegment({
      startMs,
      endMs,
      text,
      confidence: getSegmentConfidence(segment.tokens)
    });
  });

  return {
    language: typeof parsed.result?.language === "string" ? parsed.result.language : null,
    segments
  };
}

function splitSegment(
  segment: TranscriptionProviderResult["segments"][number]
): TranscriptionProviderResult["segments"] {
  const characters = [...segment.text];
  if (characters.length <= 80) return [segment];
  const chunks: TranscriptionProviderResult["segments"] = [];
  const duration = segment.endMs - segment.startMs;
  for (let offset = 0; offset < characters.length; offset += 80) {
    const text = characters.slice(offset, offset + 80).join("").trim();
    if (!text) continue;
    const startMs = Math.round(segment.startMs + duration * (offset / characters.length));
    const endOffset = Math.min(offset + 80, characters.length);
    const endMs = Math.round(segment.startMs + duration * (endOffset / characters.length));
    if (endMs > startMs) chunks.push({ ...segment, startMs, endMs, text });
  }
  return chunks;
}

function getSegmentConfidence(tokens: unknown): number | null {
  if (!Array.isArray(tokens)) return null;
  const probabilities = tokens.flatMap((token) => {
    const item = token as { text?: unknown; p?: unknown };
    if (
      typeof item.text !== "string" ||
      item.text.startsWith("[_") ||
      typeof item.p !== "number" ||
      !Number.isFinite(item.p)
    ) {
      return [];
    }
    return [item.p];
  });
  if (probabilities.length === 0) return null;
  return probabilities.reduce((sum, value) => sum + value, 0) / probabilities.length;
}

async function runWhisperProcess(
  executablePath: string,
  args: string[],
  signal?: AbortSignal
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(executablePath, args, {
      stdio: ["ignore", "ignore", "pipe"]
    });
    let stderr = "";
    let forceKillTimer: ReturnType<typeof setTimeout> | null = null;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = `${stderr}${chunk}`.slice(-4_000);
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
    const onClose = (code: number | null, closeSignal: NodeJS.Signals | null) => {
      cleanup();
      if (signal?.aborted) {
        reject(signal.reason instanceof Error ? signal.reason : new Error("转写已取消"));
      } else if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            stderr.trim() ||
              `本地 Whisper 退出异常（code=${code ?? "null"}, signal=${closeSignal ?? "none"}）`
          )
        );
      }
    };

    child.once("error", onError);
    child.once("close", onClose);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}
