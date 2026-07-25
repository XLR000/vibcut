import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseTransformersOutput,
  TransformersWhisperProvider
} from "./transformersWhisperProvider";

let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-transformers-whisper-"));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("TransformersWhisperProvider", () => {
  it("delegates worker execution and converts timestamp chunks", async () => {
    const audioPath = path.join(tempDir, "audio.wav");
    fs.writeFileSync(audioPath, "audio");
    const run = vi.fn(async (_workerPath: string, args: string[]) => {
      fs.writeFileSync(
        args[1],
        JSON.stringify({
          text: "你好世界",
          chunks: [
            { timestamp: [0, 1.25], text: " 你好 " },
            { timestamp: [1.25, 2.5], text: "世界" }
          ]
        })
      );
    });
    const provider = new TransformersWhisperProvider({
      workerPath: "/app/transformersWhisperWorker.cjs",
      cacheDir: path.join(tempDir, "cache"),
      run
    });

    await expect(
      provider.transcribe({ audioPath, cloudConsent: false })
    ).resolves.toEqual({
      language: "zh",
      segments: [
        { startMs: 0, endMs: 1_250, text: "你好", confidence: null },
        { startMs: 1_250, endMs: 2_500, text: "世界", confidence: null }
      ]
    });
    expect(run).toHaveBeenCalledWith(
      "/app/transformersWhisperWorker.cjs",
      expect.arrayContaining([
        audioPath,
        path.join(tempDir, "cache"),
        "onnx-community/whisper-small",
        "https://huggingface.co/",
        "zh"
      ]),
      undefined
    );
  });

  it("rejects output without timestamp chunks", () => {
    expect(() => parseTransformersOutput(JSON.stringify({ text: "missing" })))
      .toThrow("没有返回时间戳");
  });
});
