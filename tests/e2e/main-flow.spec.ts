import { applyTimeline, expect, prepareReadyProject, test } from "./vibcut.fixture";

test("creates a project and completes the talking-head review flow", async ({ vibcut }) => {
  await prepareReadyProject(vibcut);
  await applyTimeline(vibcut.page);

  await vibcut.page.getByRole("button", { name: "片段 1" }).click();
  const boundary = vibcut.page.getByLabel("片段边界");
  await expect(boundary).toContainText("0:00.0");
  await vibcut.page.getByTitle("入点增加 0.1 秒").click();
  await expect(boundary).toContainText("0:00.1");

  await vibcut.page.getByRole("tab", { name: "字幕" }).click();
  const firstSubtitle = vibcut.page.getByLabel("字幕 1");
  await expect(firstSubtitle).toHaveValue("今天我们来聊剪辑");
  await firstSubtitle.fill("今天直接聊剪辑");
  await firstSubtitle.blur();
  await expect(firstSubtitle).toHaveValue("今天直接聊剪辑");
  await expect(vibcut.page.getByRole("slider", { name: "字幕时间轴" })).toBeVisible();
});
