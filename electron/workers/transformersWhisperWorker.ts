import fs from "node:fs";

async function main(): Promise<void> {
  const [audioPath, outputPath, cacheDir, modelId, modelHost, language] =
    process.argv.slice(2);
  if (!audioPath || !outputPath || !cacheDir || !modelId || !modelHost || !language) {
    throw new Error("本地转写进程参数不完整");
  }
  const { env, pipeline } = await import("@huggingface/transformers");
  env.cacheDir = cacheDir;
  env.allowRemoteModels = true;
  env.remoteHost = modelHost;
  const transcriber = await pipeline("automatic-speech-recognition", modelId, {
    device: "cpu",
    dtype: "q8"
  });
  try {
    const output = await transcriber(readPcm16Wav(audioPath), {
      return_timestamps: true,
      chunk_length_s: 30,
      stride_length_s: 5,
      language,
      task: "transcribe"
    });
    fs.writeFileSync(outputPath, JSON.stringify(output), "utf8");
  } finally {
    await transcriber.dispose();
  }
}

export function readPcm16Wav(filePath: string): Float32Array {
  const buffer = fs.readFileSync(filePath);
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("本地转写只支持 WAV 音频");
  }
  let offset = 12;
  let format: { channels: number; sampleRate: number; bitsPerSample: number } | null = null;
  let data: Buffer | null = null;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + chunkSize > buffer.length) throw new Error("WAV 文件结构无效");
    if (chunkId === "fmt ") {
      if (buffer.readUInt16LE(start) !== 1) throw new Error("WAV 必须是 PCM 格式");
      format = {
        channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        bitsPerSample: buffer.readUInt16LE(start + 14)
      };
    } else if (chunkId === "data") {
      data = buffer.subarray(start, start + chunkSize);
    }
    offset = start + chunkSize + (chunkSize % 2);
  }
  if (!format || !data) throw new Error("WAV 缺少音频数据");
  if (format.channels !== 1 || format.sampleRate !== 16_000 || format.bitsPerSample !== 16) {
    throw new Error("WAV 必须是 16kHz 单声道 16-bit PCM");
  }
  const samples = new Float32Array(data.length / 2);
  for (let index = 0; index < samples.length; index += 1) {
    const value = data.readInt16LE(index * 2);
    samples[index] = value < 0 ? value / 32_768 : value / 32_767;
  }
  return samples;
}

void main().catch((error: unknown) => {
  process.stderr.write(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
