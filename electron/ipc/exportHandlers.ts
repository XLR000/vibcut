import fs from "node:fs";
import path from "node:path";
import { BrowserWindow, dialog, ipcMain, shell } from "electron";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import {
  exportJobActionInputSchema,
  listExportJobsInputSchema,
  selectExportPathInputSchema,
  startExportInputSchema
} from "../../src/shared/validation/exportSchemas";
import type { ExportService } from "../services/export/exportService";
import { assertTrustedSender } from "./trustedSender";

export function registerExportHandlers(exportService: ExportService): void {
  ipcMain.handle(IPC_CHANNELS.EXPORT_SELECT_PATH, async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = selectExportPathInputSchema.parse(input ?? {});
    const baseName = path.basename(parsed.defaultName?.trim() || "VibCut-export.mp4");
    const defaultName = baseName.toLowerCase().endsWith(".mp4") ? baseName : `${baseName}.mp4`;
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const options = {
      title: "导出 MP4",
      defaultPath: defaultName,
      filters: [{ name: "MP4 视频", extensions: ["mp4"] }]
    };
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);
    const filePath = result.canceled ? null : result.filePath ?? null;
    return { filePath, exists: filePath ? fs.existsSync(filePath) : false };
  });
  ipcMain.handle(IPC_CHANNELS.EXPORT_START, (event, input: unknown) => {
    assertTrustedSender(event);
    return exportService.start(startExportInputSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.EXPORT_LIST, (event, input: unknown) => {
    assertTrustedSender(event);
    return exportService.list(listExportJobsInputSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.EXPORT_CANCEL, (event, input: unknown) => {
    assertTrustedSender(event);
    return exportService.cancel(exportJobActionInputSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.EXPORT_RETRY, (event, input: unknown) => {
    assertTrustedSender(event);
    return exportService.retry(exportJobActionInputSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.EXPORT_OPEN_LOCATION, (event, input: unknown) => {
    assertTrustedSender(event);
    const job = exportService.get(exportJobActionInputSchema.parse(input).jobId);
    if (job.status !== "succeeded" || !fs.existsSync(job.outputPath)) {
      throw new Error("导出文件不存在");
    }
    shell.showItemInFolder(job.outputPath);
  });

  exportService.subscribe((job) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.EXPORT_UPDATED, job);
    }
  });
}
