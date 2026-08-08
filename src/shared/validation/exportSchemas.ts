import { z } from "zod";

export const startExportInputSchema = z.object({
  projectId: z.string().min(1),
  mediaAssetId: z.string().min(1),
  resolution: z.enum(["1080p", "4k", "source", "custom"]),
  aspectRatio: z.enum(["16:9", "9:16", "1:1"]),
  customWidth: z.number().int().optional(),
  customHeight: z.number().int().optional(),
  includeSubtitles: z.boolean(),
  outputPath: z.string().min(1),
  overwriteExisting: z.boolean().optional()
});

export const listExportJobsInputSchema = z.object({
  projectId: z.string().min(1),
  mediaAssetId: z.string().min(1)
});

export const exportJobActionInputSchema = z.object({
  jobId: z.string().min(1),
  overwriteExisting: z.boolean().optional()
});

export const selectExportPathInputSchema = z.object({
  defaultName: z.string().max(180).optional()
});
