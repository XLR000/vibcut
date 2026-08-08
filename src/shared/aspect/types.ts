export type AspectRatio = "16:9" | "9:16" | "1:1";

export interface CropSettingsSummary {
  id: string;
  projectId: string;
  mediaAssetId: string;
  aspectRatio: AspectRatio;
  cropX: number;
  cropY: number;
  cropScale: number;
  updatedAt: number;
}

export interface GetCropSettingsInput {
  projectId: string;
  mediaAssetId: string;
}

export interface UpdateCropSettingsInput extends GetCropSettingsInput {
  aspectRatio?: AspectRatio;
  cropX?: number;
  cropY?: number;
  cropScale?: number;
}
