import fs from "node:fs";
import { execFileSync } from "node:child_process";
import ffprobe from "@ffprobe-installer/ffprobe";
import { applyTimeline, expect, prepareReadyProject, setSaveDialog, test } from "./vibcut.fixture";

test("exports the reviewed timeline from the export panel", async ({ vibcut }) => {
  await prepareReadyProject(vibcut);
  await applyTimeline(vibcut.page);
  await setSaveDialog(vibcut.app, vibcut.outputPath);

  await vibcut.page.getByTitle("导出").click();
  await expect(vibcut.page.getByRole("region", { name: "视频导出" })).toBeVisible();
  await vibcut.page.getByRole("button", { name: "选择导出位置" }).click();
  await expect(vibcut.page.locator("#export-path")).toHaveValue(vibcut.outputPath);
  await expect(vibcut.page.getByRole("button", { name: "导出 MP4" })).toBeEnabled();
  await vibcut.page.getByRole("button", { name: "导出 MP4" }).click();

  await expect(vibcut.page.getByRole("region", { name: "导出状态" })).toContainText("导出完成", { timeout: 60_000 });
  expect(fs.existsSync(vibcut.outputPath)).toBe(true);
  expect(fs.statSync(vibcut.outputPath).size).toBeGreaterThan(10_000);
  const metadata = JSON.parse(execFileSync(ffprobe.path, [
    "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration",
    "-of", "json", vibcut.outputPath
  ], { encoding: "utf8" })) as {
    streams: Array<{ codec_type: string; codec_name: string; width?: number; height?: number }>;
    format: { duration: string };
  };
  expect(metadata.streams).toContainEqual(expect.objectContaining({
    codec_type: "video",
    codec_name: "h264",
    width: 1920,
    height: 1080
  }));
  expect(metadata.streams).toContainEqual(expect.objectContaining({ codec_type: "audio", codec_name: "aac" }));
  expect(Number(metadata.format.duration)).toBeGreaterThan(0);
});
