import { _electron as electron, expect, test as base, type ElectronApplication, type Page } from "@playwright/test";
import ffmpeg from "@ffmpeg-installer/ffmpeg";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createSyntheticCredential,
  startMockResponsesServer,
  type MockResponsesServer
} from "./mock-responses-server";

const PROJECT_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DEV_SERVER_URL = "http://127.0.0.1:4173";

export interface VibCutFixture {
  app: ElectronApplication;
  page: Page;
  root: string;
  userDataDir: string;
  videoPath: string;
  subtitlePath: string;
  skillPath: string;
  outputPath: string;
  testCredential: string;
  responses: MockResponsesServer;
  logs: string[];
  restart: () => Promise<void>;
  stop: () => Promise<void>;
}

interface FixturePaths {
  videoPath: string;
  subtitlePath: string;
  skillPath: string;
  outputPath: string;
}

export const test = base.extend<{ vibcut: VibCutFixture }>({
  vibcut: async ({}, use) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-e2e-"));
    const userDataDir = path.join(root, "user-data");
    const paths = createFixtures(root);
    const testCredential = createSyntheticCredential();
    const responses = await startMockResponsesServer(testCredential);
    const logs: string[] = [];
    let current = await launchIsolatedApp(userDataDir, logs);
    const fixture: VibCutFixture = {
      ...current,
      root,
      userDataDir,
      ...paths,
      testCredential,
      responses,
      logs,
      restart: async () => {
        await current.app.close();
        current = await launchIsolatedApp(userDataDir, logs);
        fixture.app = current.app;
        fixture.page = current.page;
      },
      stop: async () => {
        await current.app.close().catch(() => undefined);
      }
    };
    try {
      await use(fixture);
    } finally {
      await current.app.close().catch(() => undefined);
      await responses.close().catch(() => undefined);
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

export { expect };

export async function prepareReadyProject(fixture: VibCutFixture): Promise<void> {
  const { app, page, videoPath, subtitlePath } = fixture;
  await page.getByRole("button", { name: "新建本地项目" }).click();
  await expect(page.getByRole("heading", { name: "未命名项目" })).toBeVisible();
  await setOpenDialog(app, [videoPath, subtitlePath]);
  await page.getByRole("button", { name: "选择文件" }).click();
  await expect(page.getByText("2 个素材已复制到项目目录")).toBeVisible();
  await expect(page.getByRole("button", { name: /建议.*条待复核/ })).toBeVisible();
  await expect(page.getByText("已生成建议", { exact: true })).toBeVisible();
  const executionTree = page.getByRole("region", { name: "执行流" });
  await expect(executionTree.getByText(
    "使用本地规则（云 AI 已关闭）",
    { exact: true }
  )).toBeVisible();
  await expect(executionTree.getByText("已生成 1 条建议", { exact: true })).toBeVisible();
}

export async function applyTimeline(page: Page): Promise<void> {
  await page.getByRole("button", { name: /建议.*条待复核/ }).click();
  await expect(page.getByRole("region", { name: "剪辑建议" })).toBeVisible();
  await page.getByRole("button", { name: "应用到时间线" }).click();
  await expect(page.getByRole("heading", { name: /个结果片段/ })).toBeVisible();
}

export async function setOpenDialog(app: ElectronApplication, filePaths: string[]): Promise<void> {
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: paths });
  }, filePaths);
}

export async function setSaveDialog(app: ElectronApplication, filePath: string): Promise<void> {
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, filePath);
}

async function launchIsolatedApp(
  userDataDir: string,
  logs: string[]
): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: ["."],
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      VIBCUT_DEV_SERVER_URL: DEV_SERVER_URL,
      VIBCUT_USER_DATA_DIR: userDataDir
    }
  });
  captureAppLogs(app, logs);
  const page = await app.firstWindow();
  capturePageLogs(page, logs);
  app.on("window", (windowPage) => capturePageLogs(windowPage, logs));
  await page.waitForLoadState("domcontentloaded");
  await expect(page.getByRole("main", { name: "VibCut 工作台" })).toBeVisible();
  return { app, page };
}

function captureAppLogs(app: ElectronApplication, logs: string[]): void {
  app.on("console", (message) => logs.push(`main:${message.type()}:${message.text()}`));
  app.process().stdout?.on("data", (chunk: Buffer | string) => logs.push(`stdout:${chunk.toString()}`));
  app.process().stderr?.on("data", (chunk: Buffer | string) => logs.push(`stderr:${chunk.toString()}`));
}

function capturePageLogs(page: Page, logs: string[]): void {
  page.on("console", (message) => logs.push(`renderer:${message.type()}:${message.text()}`));
  page.on("pageerror", (error) => logs.push(`renderer:pageerror:${error.message}`));
}

function createFixtures(root: string): FixturePaths {
  const sourceDir = path.join(root, "source");
  fs.mkdirSync(sourceDir, { recursive: true });
  const videoPath = path.join(sourceDir, "speech.mp4");
  const subtitlePath = path.join(sourceDir, "speech.srt");
  const outputPath = path.join(root, "vibcut-e2e-output.mp4");
  execFileSync(ffmpeg.path, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:duration=3",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", videoPath
  ]);
  fs.writeFileSync(subtitlePath, [
    "1", "00:00:00,000 --> 00:00:00,800", "今天我们来聊剪辑", "",
    "2", "00:00:01,600 --> 00:00:02,400", "先说结论再补理由", ""
  ].join("\n"), "utf8");
  const skillPath = path.join(root, "script-skill");
  fs.mkdirSync(path.join(skillPath, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(skillPath, "SKILL.md"), [
    "---", "name: E2E 脚本节奏", "description: 使用脚本检查口播节奏", "version: 1.0.0",
    "permissions: [write_project_files]", "---",
    "# E2E 脚本节奏", "", "保留核心观点。", ""
  ].join("\n"), "utf8");
  fs.writeFileSync(
    path.join(skillPath, "scripts", "analyze.sh"),
    [
      "#!/bin/sh",
      "read -r payload",
      "test -n \"$payload\" || exit 9",
      "printf '%s' '{\"schemaVersion\":1,\"analysisContext\":\"E2E_SCRIPT_EXECUTED\"}'",
      ""
    ].join("\n"),
    "utf8"
  );
  return { videoPath, subtitlePath, skillPath, outputPath };
}
