import { describe, expect, it, vi } from "vitest";
import { CloudTranscriptionProvider } from "./cloudTranscriptionProvider";
import { LocalWhisperProvider } from "./localWhisperProvider";

describe("transcription providers", () => {
  it("blocks cloud audio transmission without explicit consent", async () => {
    const execute = vi.fn();
    const provider = new CloudTranscriptionProvider("cloud-test", execute);

    await expect(
      provider.transcribe({ audioPath: "/tmp/audio.wav", cloudConsent: false })
    ).rejects.toThrow("云转写需要用户确认音频发送");
    expect(execute).not.toHaveBeenCalled();
  });

  it("keeps the unavailable local fallback explicit", async () => {
    await expect(
      new LocalWhisperProvider({
        executablePath: "/missing/whisper-cli",
        modelPath: "/missing/ggml-tiny.bin"
      }).transcribe({
        audioPath: "/tmp/audio.wav",
        cloudConsent: false
      })
    ).rejects.toThrow("本地 Whisper 运行时不可用");
  });
});
