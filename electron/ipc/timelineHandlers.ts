import { ipcMain } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import type { TimelineService } from "../services/timelineService";
import { assertTrustedSender } from "./trustedSender";

const stateSchema = z.object({
  projectId: z.string().min(1),
  mediaAssetId: z.string().min(1)
});
const applySchema = stateSchema.extend({
  selectedSuggestionIds: z.array(z.string().min(1)).max(2_000)
});
const historySchema = z.object({
  projectId: z.string().min(1),
  timelineId: z.string().min(1)
});
const adjustSchema = historySchema.extend({
  clipId: z.string().min(1),
  edge: z.enum(["start", "end"]),
  deltaMs: z.number().int().min(-10_000).max(10_000)
    .refine((value) => value !== 0 && value % 100 === 0)
});
const deleteSchema = historySchema.extend({ clipId: z.string().min(1) });

export function registerTimelineHandlers(service: TimelineService): void {
  ipcMain.handle(IPC_CHANNELS.TIMELINE_STATE_GET, (event, input: unknown) => {
    assertTrustedSender(event);
    return service.getState(stateSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.TIMELINE_APPLY, (event, input: unknown) => {
    assertTrustedSender(event);
    return service.applySuggestions(applySchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.TIMELINE_APPLY_CANCEL, (event, input: unknown) => {
    assertTrustedSender(event);
    return service.cancelApply(stateSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.TIMELINE_ADJUST_BOUNDARY, (event, input: unknown) => {
    assertTrustedSender(event);
    return service.adjustBoundary(adjustSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.TIMELINE_DELETE_CLIP, (event, input: unknown) => {
    assertTrustedSender(event);
    return service.deleteClip(deleteSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.TIMELINE_UNDO, (event, input: unknown) => {
    assertTrustedSender(event);
    return service.undo(historySchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.TIMELINE_REDO, (event, input: unknown) => {
    assertTrustedSender(event);
    return service.redo(historySchema.parse(input));
  });
}
