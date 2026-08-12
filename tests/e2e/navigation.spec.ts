import { expect, prepareReadyProject, test } from "./vibcut.fixture";

test("routes every workbench navigation entry to its real panel", async ({ vibcut }) => {
  const { page } = vibcut;

  await page.getByTitle("素材").click();
  await expect(page.getByRole("region", { name: "素材面板" })).toBeVisible();

  await page.getByTitle("Skills").click();
  await expect(page.getByRole("region", { name: "Skills 管理" })).toBeVisible();

  await page.getByTitle("导出").click();
  await expect(page.getByRole("region", { name: "视频导出" })).toBeVisible();

  await page.getByTitle("设置").click();
  await expect(page.getByRole("region", { name: "设置面板" })).toBeVisible();
  const providerSettings = page.getByRole("region", { name: "Provider 设置" });
  await expect(providerSettings).toBeVisible();
  await expect(providerSettings).toContainText("通义千问");
  await expect(providerSettings).toContainText("自定义 Responses");

  await page.getByTitle("折叠面板").click();
  await expect(page.getByLabel("功能面板")).toHaveCount(0);
  await expect(page.getByLabel("剪辑工作区")).toBeVisible();
  await expect(page.getByLabel("复核面板")).toBeVisible();
  await expect
    .poll(async () => (await page.getByLabel("剪辑工作区").boundingBox())?.width ?? 0)
    .toBeGreaterThan(500);
  await page.getByTitle("Agent").click();
  await expect(page.getByRole("region", { name: "Agent 指令" })).toBeVisible();

  for (const tabName of ["建议", "字幕", "素材"]) {
    await page.getByRole("tab", { name: tabName }).click();
    await expect(page.getByRole("tab", { name: tabName })).toHaveAttribute("aria-selected", "true");
  }

  await prepareReadyProject(vibcut);
  const stageRoutes = [
    [/素材.*已导入/, "素材"],
    [/字幕.*已就绪/, "字幕"],
    [/建议.*条待复核/, "建议"]
  ] as const;
  for (const [stageName, tabName] of stageRoutes) {
    await page.getByRole("button", { name: stageName }).click();
    await expect(page.getByRole("tab", { name: tabName })).toHaveAttribute("aria-selected", "true");
  }
  await page.getByRole("button", { name: /时间线.*待应用/ }).click();
  await expect(page.getByRole("region", { name: "轻量时间线" })).toBeFocused();
});
