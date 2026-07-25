import { z } from "zod";

export const supportedMediaExtensions = [".mp4", ".mov", ".srt", ".vtt"] as const;

export const importMediaInputSchema = z.object({
  projectId: z.string().min(1),
  filePaths: z.array(z.string().min(1)).min(1)
});

export const removeMediaAssetInputSchema = z.object({
  projectId: z.string().min(1),
  assetId: z.string().min(1)
});

export const prepareMediaInputSchema = z.object({
  projectId: z.string().min(1),
  assetId: z.string().min(1),
  force: z.boolean().optional()
});

export function isSupportedMediaExtension(extension: string): boolean {
  return supportedMediaExtensions.includes(extension.toLowerCase() as SupportedMediaExtension);
}

type SupportedMediaExtension = (typeof supportedMediaExtensions)[number];
