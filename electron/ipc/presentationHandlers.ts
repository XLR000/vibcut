import { ipcMain } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import type { CropSettingsService } from "../services/cropSettingsService";
import type { SubtitleTrackService } from "../services/subtitleTrackService";
import { assertTrustedSender } from "./trustedSender";

const mediaContextSchema = z.object({
  projectId: z.string().min(1),
  mediaAssetId: z.string().min(1)
});
const subtitleTrackSchema = mediaContextSchema.extend({
  enabled: z.boolean().optional(),
  style: z.enum(["basic"]).optional()
}).refine((input) => input.enabled !== undefined || input.style !== undefined);
const subtitleCueSchema = z.object({
  projectId: z.string().min(1),
  cueId: z.string().min(1),
  text: z.string().optional(),
  hidden: z.boolean().optional(),
  restoreOriginal: z.boolean().optional()
}).refine(
  (input) => input.text !== undefined || input.hidden !== undefined || input.restoreOriginal === true
);
const cropUpdateSchema = mediaContextSchema.extend({
  aspectRatio: z.enum(["16:9", "9:16", "1:1"]).optional(),
  cropX: z.number().min(0).max(1).optional(),
  cropY: z.number().min(0).max(1).optional(),
  cropScale: z.number().min(1).max(3).multipleOf(0.01).optional()
}).refine((input) =>
  input.aspectRatio !== undefined || input.cropX !== undefined ||
  input.cropY !== undefined || input.cropScale !== undefined
);

export function registerPresentationHandlers(
  subtitles: SubtitleTrackService,
  crops: CropSettingsService
): void {
  ipcMain.handle(IPC_CHANNELS.SUBTITLE_TRACK_GET, (event, input: unknown) => {
    assertTrustedSender(event);
    return subtitles.getState(mediaContextSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.SUBTITLE_TRACK_UPDATE, (event, input: unknown) => {
    assertTrustedSender(event);
    return subtitles.updateTrack(subtitleTrackSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.SUBTITLE_CUE_UPDATE, (event, input: unknown) => {
    assertTrustedSender(event);
    return subtitles.updateCue(subtitleCueSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.CROP_SETTINGS_GET, (event, input: unknown) => {
    assertTrustedSender(event);
    return crops.getState(mediaContextSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.CROP_SETTINGS_UPDATE, (event, input: unknown) => {
    assertTrustedSender(event);
    return crops.update(cropUpdateSchema.parse(input));
  });
}
