import { spawnSync } from "node:child_process";
import { _electron as electron, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const appBundle = path.resolve("release/mac-arm64/VibCut.app");
const contents = path.join(appBundle, "Contents");
const executablePath = path.join(contents, "MacOS", "VibCut");
const resources = path.join(contents, "Resources");
const infoPlist = path.join(contents, "Info.plist");

verifyBundleStructure();
verifyBundleMetadata();

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-packaged-smoke-"));
const rendererErrors: string[] = [];
const observedPages = new WeakSet<Page>();
const observePage = (page: Page): void => {
  if (observedPages.has(page)) return;
  observedPages.add(page);
  page.on("pageerror", (error) => rendererErrors.push(`pageerror: ${error.message}`));
  page.on("requestfailed", (request) => rendererErrors.push(
    `requestfailed: ${request.url()} ${request.failure()?.errorText ?? "unknown"}`
  ));
  page.on("console", (message) => {
    if (message.type() === "error") rendererErrors.push(`console: ${message.text()}`);
  });
};

const app = await electron.launch({
  executablePath,
  env: { ...process.env, VIBCUT_USER_DATA_DIR: userDataDir }
});
app.on("window", observePage);
try {
  const page = await app.firstWindow();
  observePage(page);
  await page.getByRole("main", { name: "VibCut 工作台" }).waitFor({ state: "visible", timeout: 20_000 });
  for (const [entry, panel] of [
    ["素材", "素材面板"],
    ["Skills", "Skills 管理"],
    ["导出", "视频导出"],
    ["设置", "设置面板"]
  ] as const) {
    await page.getByTitle(entry).click();
    await page.getByRole("region", { name: panel }).waitFor({ state: "visible" });
  }
  await verifyProviderSettings(page);
  await page.getByTitle("折叠面板").click();
  const workspaceBox = await page.getByLabel("剪辑工作区").boundingBox();
  if (!workspaceBox || workspaceBox.width <= 500) {
    throw new Error(`打包应用折叠后工作区宽度异常：${workspaceBox?.width ?? 0}px`);
  }
  await page.getByTitle("Agent").click();
  await page.getByRole("region", { name: "Agent 指令" }).waitFor({ state: "visible" });
  await page.waitForTimeout(500);

  const renderer = await page.evaluate(() => ({
    title: document.title,
    url: window.location.href,
    protocol: window.location.protocol,
    stylesheetCount: document.styleSheets.length,
    assetUrls: Array.from(document.querySelectorAll<HTMLLinkElement | HTMLScriptElement>(
      'link[rel="stylesheet"][href], script[src]'
    )).map((element) => element instanceof HTMLLinkElement ? element.href : element.src)
  }));
  if (renderer.title !== "VibCut") throw new Error(`打包应用标题异常：${renderer.title}`);
  const expectedUrl = pathToFileURL(path.join(resources, "app.asar", "dist", "index.html")).href;
  if (renderer.url !== expectedUrl) throw new Error(`打包应用入口异常：${renderer.url}`);
  if (renderer.protocol !== "file:") throw new Error(`打包应用未通过 file:// 加载：${renderer.protocol}`);
  if (renderer.stylesheetCount < 1) throw new Error("打包应用未加载样式表");
  if (renderer.assetUrls.length < 2 || renderer.assetUrls.some((url) => !url.startsWith("file://"))) {
    throw new Error(`打包应用资源路径异常：${renderer.assetUrls.join(", ")}`);
  }
  if (rendererErrors.length > 0) throw new Error(`打包应用存在资源或渲染错误：\n${rendererErrors.join("\n")}`);
  console.log(`PASS arm64 未使用 Developer ID 签名的打包应用启动成功：${appBundle}`);
} finally {
  await app.close().catch(() => undefined);
  fs.rmSync(userDataDir, { recursive: true, force: true });
}

function verifyBundleStructure(): void {
  const requiredPaths = [
    executablePath,
    infoPlist,
    path.join(resources, "app.asar"),
    path.join(resources, "app.asar.unpacked", "node_modules", "@ffmpeg-installer", "ffmpeg"),
    path.join(resources, "app.asar.unpacked", "node_modules", "@ffprobe-installer", "ffprobe")
  ];
  const missing = requiredPaths.filter((requiredPath) => !fs.existsSync(requiredPath));
  if (missing.length > 0) {
    throw new Error(`打包产物不完整，请先运行 pnpm package:mac：\n${missing.join("\n")}`);
  }
}

function verifyBundleMetadata(): void {
  const architecture = command("/usr/bin/lipo", ["-archs", executablePath]);
  if (architecture !== "arm64") throw new Error(`打包架构异常：${architecture}`);

  const bundleId = plistValue("CFBundleIdentifier");
  if (bundleId !== "com.vibcut.desktop") throw new Error(`Bundle ID 异常：${bundleId}`);
  const minimumSystemVersion = plistValue("LSMinimumSystemVersion");
  if (minimumSystemVersion !== "13.0.0") {
    throw new Error(`最低系统版本异常：${minimumSystemVersion}`);
  }

  const signature = command("/usr/bin/codesign", ["-dv", "--verbose=4", appBundle], true);
  if (!signature.includes("Signature=adhoc") || !signature.includes("TeamIdentifier=not set")) {
    throw new Error("打包产物意外包含 Developer ID 签名");
  }
  if (signature.includes("Authority=")) throw new Error("打包产物意外包含签名证书 Authority");
}

async function verifyProviderSettings(page: Page): Promise<void> {
  await page.getByRole("heading", { name: "Provider", exact: true }).waitFor({ state: "visible" });
  for (const label of ["通义千问配置", "自定义 Responses配置"] as const) {
    const group = page.getByRole("group", { name: label });
    await group.waitFor({ state: "visible" });
    const credential = group.getByLabel("API Key");
    if (await credential.getAttribute("type") !== "password") {
      throw new Error(`打包应用 ${label} 的 API Key 控件未隐藏输入`);
    }
  }
  await page.getByRole("checkbox", { name: "允许当前项目使用云 AI" }).waitFor({ state: "visible" });
}

function plistValue(key: string): string {
  return command("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", infoPlist]);
}

function command(file: string, args: string[], includeStderr = false): string {
  const result = spawnSync(file, args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`命令执行失败：${file} ${args.join(" ")}\n${result.stderr}`);
  }
  return `${result.stdout}${includeStderr ? result.stderr : ""}`.trim();
}
