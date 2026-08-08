import fs from "node:fs";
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
});
