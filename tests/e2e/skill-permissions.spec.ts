import fs from "node:fs";
import { expect, prepareReadyProject, setOpenDialog, test } from "./vibcut.fixture";

test("holds a script Skill until the user decides its one-time permission", async ({ vibcut }) => {
  await prepareReadyProject(vibcut);
  await setOpenDialog(vibcut.app, [vibcut.skillPath]);
  await vibcut.page.getByTitle("Skills").click();
  await vibcut.page.getByRole("button", { name: "文件夹" }).click();
  await expect(vibcut.page.getByRole("heading", { name: "E2E 脚本节奏" })).toBeVisible();

  await vibcut.page.getByTitle("Agent").click();
  await vibcut.page.getByLabel("选择 Skill").selectOption({ label: "E2E 脚本节奏" });
  await vibcut.page.getByRole("button", { name: "生成建议" }).click();
  const prompt = vibcut.page.getByRole("region", { name: "Skill 权限确认" });
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText("执行 Shell 命令");
  await expect(prompt).toContainText("Skill 包/scripts/analyze.sh");
  await expect(vibcut.page.getByRole("button", { name: "等待授权", exact: true })).toBeDisabled();
  expect(fs.existsSync(vibcut.scriptMarkerPath)).toBe(false);

  await prompt.getByRole("button", { name: "拒绝" }).click();
  await expect(prompt).toBeHidden();
  await expect(vibcut.page.locator(".execution-tree .agent-error")).toHaveText("用户拒绝了 Skill scripts 权限");
  expect(fs.existsSync(vibcut.scriptMarkerPath)).toBe(false);
});
