import type { AspectRatio } from "../../../src/shared/aspect/types";
import type { ExportResolution } from "../../../src/shared/export/types";
export { PLATFORM_EXPORT_PRESETS } from "../../../src/shared/export/presets";
import { PLATFORM_EXPORT_PRESETS } from "../../../src/shared/export/presets";

export type { ExportResolution } from "../../../src/shared/export/types";

export function resolveExportDimensions(input: {
  resolution: ExportResolution;
  aspectRatio: AspectRatio;
  sourceWidth: number;
  sourceHeight: number;
  customWidth?: number;
  customHeight?: number;
}): { width: number; height: number } {
  if (input.resolution === "custom") {
    return validateCustomDimensions(input.customWidth ?? 0, input.customHeight ?? 0);
  }
  if (input.resolution === "source") {
    if (!Number.isFinite(input.sourceWidth) || !Number.isFinite(input.sourceHeight) || input.sourceWidth < 2 || input.sourceHeight < 2) {
      throw new Error("无法读取原始视频尺寸");
    }
    return { width: floorEven(input.sourceWidth), height: floorEven(input.sourceHeight) };
  }
  const longEdge = input.resolution === "4k" ? 3840 : 1920;
  const shortEdge = input.resolution === "4k" ? 2160 : 1080;
  if (input.aspectRatio === "9:16") return { width: shortEdge, height: longEdge };
  if (input.aspectRatio === "1:1") return { width: shortEdge, height: shortEdge };
  return { width: longEdge, height: shortEdge };
}

export function validateCustomDimensions(width: number, height: number): {
  width: number;
  height: number;
} {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error("自定义宽高必须是正整数");
  }
  if (width % 2 !== 0 || height % 2 !== 0) throw new Error("自定义宽高必须为偶数");
  if (Math.min(width, height) < 320) throw new Error("自定义尺寸短边不能小于 320px");
  if (Math.max(width, height) > 3840) throw new Error("自定义尺寸长边不能大于 3840px");
  return { width, height };
}

function floorEven(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2);
}
