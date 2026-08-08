import { describe, expect, it } from "vitest";
import {
  PLATFORM_EXPORT_PRESETS,
  resolveExportDimensions,
  validateCustomDimensions
} from "./exportPresets";

describe("export presets", () => {
  it.each([
    ["1080p", "16:9", 1920, 1080],
    ["1080p", "9:16", 1080, 1920],
    ["1080p", "1:1", 1080, 1080],
    ["4k", "16:9", 3840, 2160],
    ["4k", "9:16", 2160, 3840],
    ["4k", "1:1", 2160, 2160]
  ] as const)("resolves %s at %s", (resolution, aspectRatio, width, height) => {
    expect(resolveExportDimensions({
      resolution,
      aspectRatio,
      sourceWidth: 3840,
      sourceHeight: 2160
    })).toEqual({ width, height });
  });

  it("keeps the original even source dimensions regardless of platform ratio", () => {
    expect(resolveExportDimensions({
      resolution: "source",
      aspectRatio: "9:16",
      sourceWidth: 1920,
      sourceHeight: 1080
    })).toEqual({ width: 1920, height: 1080 });
  });

  it("accepts valid custom dimensions and rejects invalid boundaries", () => {
    expect(validateCustomDimensions(1280, 720)).toEqual({ width: 1280, height: 720 });
    expect(() => validateCustomDimensions(1279, 720)).toThrow("偶数");
    expect(() => validateCustomDimensions(318, 1280)).toThrow("短边不能小于 320");
    expect(() => validateCustomDimensions(2160, 3842)).toThrow("长边不能大于 3840");
  });

  it("maps platform presets without mutating project settings", () => {
    expect(PLATFORM_EXPORT_PRESETS.map((preset) => [preset.id, preset.aspectRatio])).toEqual([
      ["youtube", "16:9"],
      ["bilibili", "16:9"],
      ["vertical", "9:16"],
      ["xiaohongshu", "1:1"]
    ]);
  });
});
