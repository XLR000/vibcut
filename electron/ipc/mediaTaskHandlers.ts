import { BrowserWindow, ipcMain } from "electron";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import { prepareMediaInputSchema } from "../../src/shared/validation/mediaSchemas";
import { MediaTaskQueue } from "../services/mediaTaskQueue";
import { MediaTaskService } from "../services/mediaTaskService";
import { assertTrustedSender } from "./trustedSender";

export function registerMediaTaskHandlers(
  mediaTaskService: MediaTaskService,
  mediaTaskQueue: MediaTaskQueue
): void {
  ipcMain.handle(IPC_CHANNELS.MEDIA_TASK_START, (event, input: unknown) => {
    assertTrustedSender(event);
    return mediaTaskService.start(prepareMediaInputSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.MEDIA_TASK_CANCEL, (event, taskId: unknown) => {
    assertTrustedSender(event);
    if (typeof taskId !== "string" || taskId.length === 0) {
      throw new Error("任务 ID 不能为空");
    }
    return mediaTaskService.cancel(taskId);
  });
  ipcMain.handle(IPC_CHANNELS.MEDIA_TASK_LIST, (event, projectId: unknown) => {
    assertTrustedSender(event);
    if (typeof projectId !== "string" || projectId.length === 0) {
      throw new Error("项目 ID 不能为空");
    }
    return mediaTaskService.list(projectId);
  });

  mediaTaskQueue.subscribe((task) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.MEDIA_TASK_UPDATED, task);
    }
  });
}
