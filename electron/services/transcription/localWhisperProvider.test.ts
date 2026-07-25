import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalWhisperProvider, parseWhisperJson } from "./localWhisperProvider";

let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-whisper-provider-"));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("LocalWhisperProvider", () => {
  it("runs whisper-cli and converts its timestamped JSON output", async () => {
    const executablePath = path.join(tempDir, "whisper-cli");
    const modelPath = path.join(tempDir, "ggml-tiny.bin");
    const audioPath = path.join(tempDir, "audio.wav");
    fs.writeFileSync(executablePath, "binary");
    fs.writeFileSync(modelPath, "model");
    fs.writeFileSync(audioPath, "audio");
    const run = vi.fn(async (_executable: string, args: string[]) => {
      const outputBase = args[args.indexOf("--output-file") + 1];
      fs.writeFileSync(
        `${outputBase}.json`,
        JSON.stringify({
          result: { language: "zh" },
          transcription: [
            {
              offsets: { from: 0, to: 1230 },
              text: " 你好 ",
              tokens: [
                { text: "[_BEG_]", p: 0.01 },
                { text: "你", p: 0.8 },
                { text: "好", p: 0.6 }
              ]
            },
            { offsets: { from: 1230, to: 2500 }, text: "世界" }
          ]
        })
      );
    });
    const provider = new LocalWhisperProvider({ executablePath, modelPath, run });

    await expect(
      provider.transcribe({ audioPath, language: "zh", cloudConsent: false })
    ).resolves.toEqual({
      language: "zh",
      segments: [
        { startMs: 0, endMs: 1230, text: "你好", confidence: 0.7 },
        { startMs: 1230, endMs: 2500, text: "世界", confidence: null }
      ]
    });
    expect(run).toHaveBeenCalledWith(
      executablePath,
      expect.arrayContaining(["--model", modelPath, "--file", audioPath, "--language", "zh"]),
      undefined
    );
  });

  it("uses the packaged Transformers fallback when the CLI runtime is missing", async () => {
    const fallback = {
      id: "fallback",
      mode: "local" as const,
      transmittedData: [] as const,
      transcribe: vi.fn().mockResolvedValue({
        language: "zh",
        segments: [{ startMs: 0, endMs: 500, text: "后备转写", confidence: null }]
      })
    };
    const run = vi.fn();
    const provider = new LocalWhisperProvider({
      executablePath: path.join(tempDir, "missing-cli"),
      modelPath: path.join(tempDir, "missing-model"),
      fallback,
      run
    });

    await expect(
      provider.transcribe({ audioPath: "audio.wav", cloudConsent: false })
    ).resolves.toEqual({
      language: "zh",
      segments: [{ startMs: 0, endMs: 500, text: "后备转写", confidence: null }]
    });
    expect(fallback.transcribe).toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("splits long Whisper segments without losing text or timestamps", () => {
    const text = "中".repeat(161);
    const result = parseWhisperJson(
      JSON.stringify({
        result: { language: "zh" },
        transcription: [{ offsets: { from: 0, to: 1_610 }, text }]
      })
    );

    expect(result.segments.map((item) => item.text).join("")).toBe(text);
    expect(result.segments.map((item) => item.text.length)).toEqual([80, 80, 1]);
    expect(result.segments[0].startMs).toBe(0);
    expect(result.segments.at(-1)?.endMs).toBe(1_610);
  });
});

describe("parseWhisperJson", () => {
  it("rejects malformed timestamp segments", () => {
    expect(() =>
      parseWhisperJson(
        JSON.stringify({
          transcription: [{ offsets: { from: 1000, to: 500 }, text: "bad" }]
        })
      )
    ).toThrow("无效的第 1 个字幕片段");
  });
});
