import type { IpcMainInvokeEvent } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const senderUrl = event.senderFrame?.url;
  if (
    !senderUrl ||
    !isTrustedRendererUrl(
      senderUrl,
      path.resolve(__dirname, "../dist/index.html")
    )
  ) {
    throw new Error("拒绝来自非 VibCut 页面 IPC 调用");
  }
}

export function isTrustedRendererUrl(
  senderUrl: string,
  packagedRendererPath = path.resolve(__dirname, "../dist/index.html")
): boolean {
  try {
    const url = new URL(senderUrl);
    if (url.protocol === "file:") {
      return path.resolve(fileURLToPath(url)) === path.resolve(packagedRendererPath);
    }

    const configuredDevUrl = process.env.VIBCUT_DEV_SERVER_URL ?? "http://127.0.0.1:5173";
    return url.href === new URL(configuredDevUrl).href;
  } catch {
    return false;
  }
}
