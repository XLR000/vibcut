import type { ExportAspectRatio } from "./types";

export type PlatformExportPresetId = "youtube" | "bilibili" | "vertical" | "xiaohongshu";

export interface PlatformExportPreset {
  id: PlatformExportPresetId;
  label: string;
  aspectRatio: ExportAspectRatio;
}

export const PLATFORM_EXPORT_PRESETS: PlatformExportPreset[] = [
  { id: "youtube", label: "YouTube", aspectRatio: "16:9" },
  { id: "bilibili", label: "Bilibili", aspectRatio: "16:9" },
  { id: "vertical", label: "抖音 / TikTok / Reels / Shorts", aspectRatio: "9:16" },
  { id: "xiaohongshu", label: "小红书", aspectRatio: "1:1" }
];
