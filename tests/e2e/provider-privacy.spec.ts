import fs from "node:fs";
import path from "node:path";
import { expect, setOpenDialog, test } from "./vibcut.fixture";
import { MOCK_MODEL_REASON } from "./mock-responses-server";
import {
  collectProviderLayoutIssues,
  findPlaintextFiles,
  rendererContains
} from "./provider-privacy.helpers";

test.use({ screenshot: "off", trace: "off" });

test("persists a real Responses provider while enforcing the project cloud gate", async (
  { vibcut },
  testInfo
) => {
  let page = vibcut.page;
  const firstRunGuidance = page.getByLabel("Provider 状态");
  await expect(firstRunGuidance).toContainText("Codex");
  await expect(firstRunGuidance).toContainText("Claude Code");
  await expect(firstRunGuidance).toContainText("通义千问");
  await expect(firstRunGuidance).toContainText("自定义 Responses");
  await expect(page.getByRole("region", { name: "设置面板" })).toHaveCount(0);
  await firstRunGuidance.getByRole("button", { name: "配置 Provider" }).click();
  const firstRunSettings = page.getByRole("region", { name: "Provider 设置" });
  await expect(firstRunSettings.getByRole("heading", { name: "Codex", exact: true })).toBeVisible();
  await expect(firstRunSettings.getByRole("heading", { name: "Claude Code", exact: true })).toBeVisible();
  await expect(firstRunSettings.getByRole("heading", { name: "通义千问", exact: true })).toBeVisible();
  await expect(firstRunSettings.getByRole("heading", { name: "自定义 Responses", exact: true })).toBeVisible();
  const mainProcessCodexStatus = await getMainProcessCodexStatusText(vibcut.app);
  await expect(firstRunSettings.getByRole("article", { name: "Codex 配置" })).toContainText(
    mainProcessCodexStatus
  );
  await page.getByTitle("Agent").click();
  await page.getByRole("button", { name: "新建本地项目" }).click();
  await expect(page.getByRole("heading", { name: "未命名项目" })).toBeVisible();
  await page.getByTitle("设置").click();

  const custom = page.getByRole("group", { name: "自定义 Responses配置" });
  await configureResponses(custom, vibcut.responses.baseUrl, "mock-custom", vibcut.testCredential);
  await expect(custom.getByText("已连接", { exact: true })).toBeVisible();
  await expect(custom.getByLabel("API Key")).toHaveValue("");
  await expect(custom.getByLabel("API Key")).toHaveAttribute("placeholder", "已安全保存");

  const qwen = page.getByRole("group", { name: "通义千问配置" });
  await configureResponses(qwen, vibcut.responses.baseUrl, "mock-qwen", vibcut.testCredential);
  await qwen.getByRole("button", { name: "测试连接" }).click();
  await expect.poll(() => vibcut.responses.requestCount()).toBeGreaterThanOrEqual(3);
  await custom.getByRole("button", { name: "设为默认" }).click();
  await expect(custom.getByRole("button", { name: "当前默认" })).toBeVisible();
  await expect(custom.getByText("已连接", { exact: true })).toBeVisible();
  assertNoExposure(await rendererContains(page, vibcut.testCredential), "renderer after configuration");

  const cloudToggle = page.getByRole("checkbox", { name: "允许当前项目使用云 AI" });
  await cloudToggle.check();
  await expect(cloudToggle).toBeChecked();
  await expect(page.getByText(
    "将发送字幕文本、时间戳、剪辑目标和 Skill 规则；不会发送视频或音频"
  )).toBeVisible();
  await setOpenDialog(vibcut.app, [vibcut.videoPath, vibcut.subtitlePath]);
  await page.getByRole("button", { name: "选择文件" }).click();
  await expect(page.getByText("2 个素材已复制到项目目录")).toBeVisible();
  await page.getByTitle("Agent").click();
  await expect(page.getByText(
    "将发送字幕文本、时间戳、剪辑目标和 Skill 规则；不会发送视频或音频"
  )).toBeVisible();
  await page.getByRole("button", { name: "生成建议" }).click();
  const cloudExecutionTree = page.getByRole("region", { name: "执行流" });
  await expect(cloudExecutionTree).toContainText(/识别到 \d+ 处可复核内容/);
  await expect(cloudExecutionTree).toContainText(/已生成 \d+ 条建议/);
  await expect(page.getByText("已生成建议", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "建议" }).click();
  await expect(page.getByText(MOCK_MODEL_REASON)).toBeVisible({ timeout: 30_000 });
  expect(vibcut.responses.requests().some((request) => request.kind === "analysis")).toBe(true);

  await vibcut.restart();
  page = vibcut.page;
  await page.getByRole("button", { name: "未命名项目" }).click();
  await expect(page.getByRole("heading", { name: "未命名项目" })).toBeVisible();
  await page.getByTitle("设置").click();
  const persisted = page.getByRole("group", { name: "自定义 Responses配置" });
  await expect(persisted.getByLabel("Endpoint")).toHaveValue(vibcut.responses.baseUrl);
  await expect(persisted.getByLabel("模型 ID")).toHaveValue("mock-custom");
  await expect(persisted.getByLabel("API Key")).toHaveValue("");
  await expect(persisted.getByLabel("API Key")).toHaveAttribute("placeholder", "已安全保存");
  await expect(persisted.getByText("已连接", { exact: true })).toBeVisible();
  await expect(persisted.getByRole("button", { name: "当前默认" })).toBeVisible();

  await captureSettings(page, testInfo.outputPath("provider-settings-1440x900.png"), 1440, 900);
  await captureSettings(page, testInfo.outputPath("provider-settings-2000x1280.png"), 2000, 1280);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTitle("折叠面板").click();
  await expect(page.getByLabel("功能面板")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("provider-settings-collapsed-1440x900.png") });

  await page.getByTitle("设置").click();
  await expect(page.getByRole("region", { name: "设置面板" })).toBeVisible();
  const persistedCloudToggle = page.getByRole("checkbox", { name: "允许当前项目使用云 AI" });
  await expect(persistedCloudToggle).toBeChecked();
  await persistedCloudToggle.uncheck();
  await expect(persistedCloudToggle).not.toBeChecked();
  const requestsBeforeLocalAnalysis = vibcut.responses.requestCount();
  await page.getByTitle("Agent").click();
  await expect(page.getByRole("region", { name: "Agent 指令" })).toBeVisible();
  await expect(page.getByText("使用本地口播规则，不发送视频或字幕。")).toBeVisible();
  await page.getByRole("button", { name: "生成建议" }).click();
  await expect(page.getByRole("region", { name: "执行流" })).toContainText(
    "使用本地规则（云 AI 已关闭）"
  );
  expect(vibcut.responses.requestCount()).toBe(requestsBeforeLocalAnalysis);

  const records = vibcut.responses.requests();
  expect(records.every((record) => (
    record.authorization === "[redacted]"
      && !record.credentialInBody
      && record.pathname === "/v1/responses"
  ))).toBe(true);
  assertNoExposure(await rendererContains(page, vibcut.testCredential), "renderer after local analysis");
  assertNoExposure(
    vibcut.logs.some((entry) => entry.includes(vibcut.testCredential)),
    "captured application logs"
  );

  await vibcut.stop();
  const sqliteMatches = findPlaintextFiles(vibcut.userDataDir, vibcut.testCredential)
    .filter((filePath) => path.basename(filePath).startsWith("vibcut.sqlite"));
  const projectRoot = path.join(vibcut.userDataDir, "projects");
  const projectMatches = fs.existsSync(projectRoot)
    ? findPlaintextFiles(projectRoot, vibcut.testCredential)
    : [];
  expect(sqliteMatches).toEqual([]);
  expect(projectMatches).toEqual([]);
  expect(findPlaintextFiles(vibcut.root, vibcut.testCredential)).toEqual([]);
  if (fs.existsSync(testInfo.outputDir)) {
    expect(findPlaintextFiles(testInfo.outputDir, vibcut.testCredential)).toEqual([]);
  }
});

async function configureResponses(
  form: ReturnType<import("@playwright/test").Page["getByRole"]>,
  endpoint: string,
  modelId: string,
  credential: string
): Promise<void> {
  await form.getByLabel("Endpoint").fill(endpoint);
  await form.getByLabel("模型 ID").fill(modelId);
  await form.getByLabel("API Key").fill(credential);
  await form.getByRole("button", { name: "保存并测试" }).click();
  await expect(form.getByText("已连接", { exact: true })).toBeVisible();
}

async function captureSettings(
  page: import("@playwright/test").Page,
  screenshotPath: string,
  width: number,
  height: number
): Promise<void> {
  await page.setViewportSize({ width, height });
  expect(await collectProviderLayoutIssues(page)).toEqual([]);
  await page.screenshot({ path: screenshotPath });
}

function assertNoExposure(exposed: boolean, surface: string): void {
  if (exposed) throw new Error(`${surface} contained the plaintext test credential`);
}

async function getMainProcessCodexStatusText(
  app: import("@playwright/test").ElectronApplication
): Promise<string> {
  return app.evaluate(() => {
    const { spawnSync } = process.getBuiltinModule("node:child_process");
    const result = spawnSync("codex", ["login", "status"], { encoding: "utf8", timeout: 5_000 });
    const unavailable = result.error && "code" in result.error && result.error.code === "ENOENT";
    if (unavailable) return "未安装，无法使用";
    return result.status === 0
      ? "本机 CLI 已连接"
      : "未登录，请在 Codex CLI 完成登录";
  });
}
