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

interface TransformersWhisperProviderOptions {
  workerPath: string;
  cacheDir: string;
  modelId?: string;
  modelHosts?: string[];
  run?: WorkerRunner;
}

type WorkerRunner = (
  workerPath: string,
  args: string[],
  signal?: AbortSignal
) => Promise<void>;

export class TransformersWhisperProvider implements TranscriptionProvider {
  readonly id = "local-transformers-whisper";
  readonly mode = "local" as const;
  readonly transmittedData = [] as const;

  private readonly workerPath: string;
  private readonly cacheDir: string;
  private readonly modelId: string;
  private readonly modelHosts: string[];
  private readonly run: WorkerRunner;

  constructor(options: TransformersWhisperProviderOptions) {
    this.workerPath = options.workerPath;
    this.cacheDir = options.cacheDir;
    this.modelId = options.modelId ?? "onnx-community/whisper-small";
    this.modelHosts = options.modelHosts ?? [
      "https://huggingface.co/",
      "https://hf-mirror.com/"
    ];
    this.run = options.run ?? runWorker;
  }

  async transcribe(
    request: TranscriptionRequest,
    signal?: AbortSignal
  ): Promise<TranscriptionProviderResult> {
    const outputPath = path.join(
      os.tmpdir(),
      `vibcut-transformers-whisper-${randomUUID()}.json`
    );
    fs.mkdirSync(this.cacheDir, { recursive: true });
    try {
      const language = request.language ?? "zh";
      await this.runWithModelHostFallback(request.audioPath, outputPath, language, signal);
      signal?.throwIfAborted();
      return {
        ...parseTransformersOutput(fs.readFileSync(outputPath, "utf8")),
        language
      };
    } finally {
      fs.rmSync(outputPath, { force: true });
    }
  }

  private async runWithModelHostFallback(
    audioPath: string,
    outputPath: string,
    language: string,
    signal?: AbortSignal
  ): Promise<void> {
    let lastError: unknown;
    for (const modelHost of this.modelHosts) {
      try {
        await this.run(
          this.workerPath,
          [audioPath, outputPath, this.cacheDir, this.modelId, modelHost, language],
          signal
        );
        return;
      } catch (error) {
        if (signal?.aborted) throw error;
        lastError = error;
      }
    }
    const detail = lastError instanceof Error ? `：${lastError.message}` : "";
    throw new Error(`本地转写模型下载或加载失败${detail}`);
  }
}

export function parseTransformersOutput(content: string): TranscriptionProviderResult {
  const output = JSON.parse(content) as {
    text?: unknown;
    chunks?: unknown;
  };
  if (!Array.isArray(output.chunks)) {
    throw new Error("本地转写模型没有返回时间戳");
  }
  const segments = output.chunks.flatMap((value, index) => {
    const chunk = value as { text?: unknown; timestamp?: unknown };
    if (
      typeof chunk.text !== "string" ||
      !Array.isArray(chunk.timestamp) ||
      chunk.timestamp.length !== 2 ||
      typeof chunk.timestamp[0] !== "number" ||
      typeof chunk.timestamp[1] !== "number"
    ) {
      throw new Error(`本地转写模型返回了无效的第 ${index + 1} 个片段`);
    }
    const text = chunk.text.trim();
    const startMs = Math.round(chunk.timestamp[0] * 1_000);
    const endMs = Math.round(chunk.timestamp[1] * 1_000);
    return text && endMs > startMs
      ? [{ startMs, endMs, text, confidence: null }]
      : [];
  });
  if (segments.length === 0) throw new Error("本地转写模型没有识别到有效语音");
  return { language: null, segments };
}

function runWorker(
  workerPath: string,
  args: string[],
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [workerPath, ...args], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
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
    const onClose = (code: number | null) => {
      cleanup();
      if (signal?.aborted) {
        reject(signal.reason instanceof Error ? signal.reason : new Error("转写已取消"));
      } else if (code === 0) {
        resolve();
      } else {
        reject(new Error(stderr.trim() || `本地转写进程退出异常（code=${code ?? "null"}）`));
      }
    };
    child.once("error", onError);
    child.once("close", onClose);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}
