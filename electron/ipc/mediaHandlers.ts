import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from "electron";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import {
  importMediaInputSchema,
  removeMediaAssetInputSchema
} from "../../src/shared/validation/mediaSchemas";
import { MediaImportService } from "../services/mediaImportService";

export function registerMediaHandlers(mediaImportService: MediaImportService): void {
  ipcMain.handle(IPC_CHANNELS.MEDIA_SELECT_IMPORT_FILES, async (event) => {
    const parentWindow = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const dialogOptions: OpenDialogOptions = {
      title: "选择口播素材或字幕",
      properties: ["openFile", "multiSelections"],
      filters: [
        { name: "口播视频和字幕", extensions: ["mp4", "mov", "srt", "vtt"] },
        { name: "口播视频", extensions: ["mp4", "mov"] },
        { name: "字幕文件", extensions: ["srt", "vtt"] }
      ]
    };
    const result = parentWindow
      ? await dialog.showOpenDialog(parentWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    return { filePaths: result.canceled ? [] : result.filePaths };
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_IMPORT, (_event, input: unknown) =>
    mediaImportService.importFiles(importMediaInputSchema.parse(input))
  );

  ipcMain.handle(IPC_CHANNELS.MEDIA_LIST_PROJECT, (_event, projectId: unknown) => {
    if (typeof projectId !== "string" || projectId.length === 0) {
      throw new Error("项目 ID 不能为空");
    }

    return mediaImportService.listProjectAssets(projectId);
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_REMOVE_ASSET, (_event, input: unknown) => {
    mediaImportService.removeAsset(removeMediaAssetInputSchema.parse(input));
  });
}
