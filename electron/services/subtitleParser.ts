export interface ParsedSubtitleSegment {
  startMs: number;
  endMs: number;
  text: string;
}

export function parseSubtitle(
  content: string,
  format: "srt" | "vtt"
): ParsedSubtitleSegment[] {
  if (content.length > 5_000_000) {
    throw new Error("字幕文件过大");
  }
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  const body = format === "vtt" ? normalized.replace(/^WEBVTT[^\n]*\n+/, "") : normalized;
  if (!body) {
    throw new Error("字幕文件为空");
  }

  const segments = body
    .split(/\n{2,}/)
    .map((block) => parseBlock(block, format))
    .filter((segment): segment is ParsedSubtitleSegment => segment !== null);

  if (segments.length === 0) {
    throw new Error("未解析到有效字幕段");
  }
  if (segments.length > 50_000) {
    throw new Error("字幕段数量过多");
  }
  return segments;
}

function parseBlock(block: string, format: "srt" | "vtt"): ParsedSubtitleSegment | null {
  const lines = block.split("\n").map((line) => line.trim());
  const timingIndex = lines.findIndex((line) => line.includes("-->"));
  if (timingIndex < 0) {
    if (format === "vtt" && /^(NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0] ?? "")) {
      return null;
    }
    throw new Error("字幕段缺少时间码");
  }

  const [startValue, endWithSettings] = lines[timingIndex].split("-->").map((value) => value.trim());
  const endValue = endWithSettings?.split(/\s+/)[0];
  if (!startValue || !endValue) {
    throw new Error("字幕时间码格式错误");
  }
  const startMs = parseTimestamp(startValue, format);
  const endMs = parseTimestamp(endValue, format);
  const text = lines.slice(timingIndex + 1).filter(Boolean).join("\n");
  if (endMs <= startMs || !text) {
    throw new Error("字幕段时间或文本无效");
  }
  return { startMs, endMs, text };
}

function parseTimestamp(value: string, format: "srt" | "vtt"): number {
  const pattern =
    format === "srt"
      ? /^(?:(\d+):)?([0-5]\d):([0-5]\d),(\d{3})$/
      : /^(?:(\d+):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;
  const match = pattern.exec(value);
  if (!match) {
    throw new Error(`无效字幕时间码：${value}`);
  }
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const milliseconds = Number(match[4]);
  return (hours * 3600 + minutes * 60 + seconds) * 1_000 + milliseconds;
}
