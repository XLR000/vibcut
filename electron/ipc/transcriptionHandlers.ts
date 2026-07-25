import { BrowserWindow, ipcMain } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import { TranscriptService } from "../services/transcriptService";
import { TranscriptionService } from "../services/transcription/transcriptionService";
import { TranscriptionTaskQueue } from "../services/transcription/transcriptionTaskQueue";
import { assertTrustedSender } from "./trustedSender";

const createSchema = z.object({
  projectId: z.string().min(1),
  subtitleAssetId: z.string().min(1),
  mediaAssetId: z.string().min(1)
});
const getSchema = z.object({
  projectId: z.string().min(1),
  mediaAssetId: z.string().min(1)
});
const updateSchema = z.object({
  projectId: z.string().min(1),
  segmentId: z.string().min(1),
  text: z.string().trim().min(1).max(160)
});

const startTaskSchema = z.object({
  projectId: z.string().min(1),
  mediaAssetId: z.string().min(1),
  providerId: z.string().min(1),
  cloudConsent: z.boolean()
});

export function registerTranscriptionHandlers(
  service: TranscriptService,
  transcriptionService: TranscriptionService,
  taskQueue: TranscriptionTaskQueue
): void {
  ipcMain.handle(IPC_CHANNELS.TRANSCRIPT_GET, (event, input: unknown) => {
    assertTrustedSender(event);
    return service.getMediaTranscript(getSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.TRANSCRIPT_CREATE_FROM_SUBTITLE, (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = createSchema.parse(input);
    transcriptionService.cancelForMedia(parsed.projectId, parsed.mediaAssetId);
    return service.createFromSubtitle(parsed);
  });
  ipcMain.handle(IPC_CHANNELS.TRANSCRIPT_UPDATE_SEGMENT, (event, input: unknown) => {
    assertTrustedSender(event);
    return service.updateSegment(updateSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.TRANSCRIPTION_TASK_START, (event, input: unknown) => {
    assertTrustedSender(event);
    return transcriptionService.start(startTaskSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.TRANSCRIPTION_TASK_CANCEL, (event, taskId: unknown) => {
    assertTrustedSender(event);
    return transcriptionService.cancel(z.string().min(1).parse(taskId));
  });
  ipcMain.handle(IPC_CHANNELS.TRANSCRIPTION_TASK_LIST, (event, projectId: unknown) => {
    assertTrustedSender(event);
    return transcriptionService.list(z.string().min(1).parse(projectId));
  });
  taskQueue.subscribe((task) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.TRANSCRIPTION_TASK_UPDATED, task);
    }
  });
}
