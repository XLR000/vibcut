import type { ElectronApplication } from "@playwright/test";
import path from "node:path";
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
  await expect(prompt).toContainText("写入本次 Skill 独立输出目录");
  await expect(prompt).toContainText("项目副本/speech.mp4");
  await expect(prompt).toContainText("项目分析/Skill 输出/本次调用");
  await expect(prompt).toContainText("Skill 包/scripts/analyze.sh");
  await expect(prompt).not.toContainText("写入当前项目副本");
  await expect(prompt).not.toContainText(vibcut.root);
  await expect(vibcut.page.getByRole("button", { name: "等待授权", exact: true })).toBeDisabled();

  await prompt.getByRole("button", { name: "拒绝" }).click();
  await expect(prompt).toBeHidden();
  await expect(vibcut.page.locator(".execution-tree .agent-error")).toHaveText("用户拒绝了 Skill scripts 权限");
});

test("executes an approved script Skill, persists its output, and requests permission again", async ({ vibcut }) => {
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
  await prompt.getByRole("button", { name: "允许本次" }).click();

  const executionTree = vibcut.page.getByRole("region", { name: "执行流" });
  await expect(executionTree.getByText(
    "按用户指定使用 E2E 脚本节奏，脚本已执行",
    { exact: true }
  )).toBeVisible();
  expect(await readLatestScriptOutput(vibcut.app, vibcut.userDataDir)).toEqual({
    script_output_json: "{\"schemaVersion\":1,\"analysisContext\":\"E2E_SCRIPT_EXECUTED\"}"
  });

  await vibcut.page.getByRole("button", { name: "生成建议" }).click();
  await expect(prompt).toBeVisible();
  expect(await countPersistedScriptOutputs(vibcut.app, vibcut.userDataDir)).toBe(1);

  await prompt.getByRole("button", { name: "允许本次" }).click();
  await expect.poll(() => countPersistedScriptOutputs(vibcut.app, vibcut.userDataDir)).toBe(2);
});

function readLatestScriptOutput(
  app: ElectronApplication,
  userDataDir: string
): Promise<{ script_output_json: string } | undefined> {
  return queryDatabase(app, userDataDir, "latest") as Promise<
    { script_output_json: string } | undefined
  >;
}

async function countPersistedScriptOutputs(
  app: ElectronApplication,
  userDataDir: string
): Promise<number> {
  const row = await queryDatabase(app, userDataDir, "count") as { count: number };
  return row.count;
}

function queryDatabase(
  app: ElectronApplication,
  userDataDir: string,
  query: "latest" | "count"
): Promise<unknown> {
  return app.evaluate((_, input) => {
    const { createRequire } = process.getBuiltinModule("node:module");
    const require = createRequire(`${process.cwd()}/package.json`);
    const Database = require("better-sqlite3") as typeof import("better-sqlite3");
    const database = new Database(input.databasePath, { readonly: true });
    try {
      if (input.query === "latest") {
        return database.prepare(
          "SELECT script_output_json FROM skill_invocations ORDER BY created_at DESC LIMIT 1"
        ).get();
      }
      return database.prepare(
        "SELECT COUNT(*) AS count FROM skill_invocations WHERE script_output_json IS NOT NULL"
      ).get();
    } finally {
      database.close();
    }
  }, { databasePath: path.join(userDataDir, "vibcut.sqlite"), query });
}
