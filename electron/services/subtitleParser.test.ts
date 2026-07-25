import { describe, expect, it } from "vitest";
import { parseSubtitle } from "./subtitleParser";

describe("parseSubtitle", () => {
  it("parses SRT and preserves multiline text", () => {
    expect(
      parseSubtitle(
        "1\n00:00:01,250 --> 00:00:03,500\n第一行\n第二行\n\n2\n00:00:04,000 --> 00:00:05,000\n结束",
        "srt"
      )
    ).toEqual([
      { startMs: 1_250, endMs: 3_500, text: "第一行\n第二行" },
      { startMs: 4_000, endMs: 5_000, text: "结束" }
    ]);
  });

  it("parses WEBVTT settings and rejects invalid ranges", () => {
    expect(
      parseSubtitle("WEBVTT\n\n00:01.000 --> 00:02.500 align:start\nHello", "vtt")
    ).toEqual([{ startMs: 1_000, endMs: 2_500, text: "Hello" }]);
    expect(() => parseSubtitle("1\n00:00:02,000 --> 00:00:01,000\nBad", "srt")).toThrow(
      "字幕段时间或文本无效"
    );
    expect(() => parseSubtitle("1\n00:00:60,000 --> 00:01:01,000\nBad", "srt")).toThrow(
      "无效字幕时间码"
    );
    expect(() => parseSubtitle("1\n-1:00.000 --> 00:01.000\nBad", "vtt")).toThrow(
      "无效字幕时间码"
    );
    expect(() => parseSubtitle("x".repeat(5_000_001), "vtt")).toThrow("字幕文件过大");
    expect(() =>
      parseSubtitle(
        "1\n00:00:00,000 --> 00:00:01,000\n第一句\n\n损坏字幕块\n\n3\n00:00:02,000 --> 00:00:03,000\n第三句",
        "srt"
      )
    ).toThrow("字幕段缺少时间码");
  });
});
