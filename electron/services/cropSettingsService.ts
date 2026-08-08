import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type {
  AspectRatio,
  CropSettingsSummary,
  GetCropSettingsInput,
  UpdateCropSettingsInput
} from "../../src/shared/aspect/types";
import type { AppDatabase } from "../db/client";
import { cropSettings, mediaAssets, projects, type CropSettingsRow } from "../db/schema";

const SCALE_FACTOR = 10_000;

export class CropSettingsService {
  constructor(
    private readonly database: AppDatabase,
    private readonly now: () => number = Date.now,
    private readonly idFactory: () => string = randomUUID
  ) {}

  getState(input: GetCropSettingsInput): CropSettingsSummary {
    return this.toSummary(this.getOrCreate(input));
  }

  update(input: UpdateCropSettingsInput): CropSettingsSummary {
    const current = this.getOrCreate(input);
    if (
      input.aspectRatio === undefined && input.cropX === undefined &&
      input.cropY === undefined && input.cropScale === undefined
    ) {
      throw new Error("没有可保存的画面设置");
    }
    if (input.cropX !== undefined) validateRange(input.cropX, 0, 1, "主体水平位置");
    if (input.cropY !== undefined) validateRange(input.cropY, 0, 1, "主体垂直位置");
    if (input.cropScale !== undefined) {
      validateRange(input.cropScale, 1, 3, "画面缩放");
      if (Math.abs(Math.round(input.cropScale * 100) - input.cropScale * 100) > 1e-6) {
        throw new Error("画面缩放必须按 0.01 调整");
      }
    }
    const timestamp = this.now();
    this.database.db.update(cropSettings).set({
      ...(input.aspectRatio === undefined ? {} : { aspectRatio: input.aspectRatio }),
      ...(input.cropX === undefined ? {} : { cropX: encode(input.cropX) }),
      ...(input.cropY === undefined ? {} : { cropY: encode(input.cropY) }),
      ...(input.cropScale === undefined ? {} : { cropScale: encode(input.cropScale) }),
      updatedAt: timestamp
    }).where(eq(cropSettings.id, current.id)).run();
    return this.toSummary(this.require(current.id));
  }

  private getOrCreate(input: GetCropSettingsInput): CropSettingsRow {
    const existing = this.database.db.select().from(cropSettings)
      .where(eq(cropSettings.mediaAssetId, input.mediaAssetId)).get();
    if (existing) {
      if (existing.projectId !== input.projectId) throw new Error("画面设置不属于当前项目");
      return existing;
    }
    const owned = this.database.db.select({ asset: mediaAssets, project: projects })
      .from(mediaAssets).innerJoin(projects, eq(mediaAssets.projectId, projects.id))
      .where(and(eq(mediaAssets.id, input.mediaAssetId), eq(projects.id, input.projectId))).get();
    if (!owned || owned.asset.fileType !== "video") throw new Error("视频素材不存在");
    const timestamp = this.now();
    const id = this.idFactory();
    this.database.db.insert(cropSettings).values({
      id,
      projectId: input.projectId,
      mediaAssetId: input.mediaAssetId,
      aspectRatio: readDefaultAspectRatio(owned.project.settingsJson),
      cropX: encode(0.5),
      cropY: encode(0.5),
      cropScale: encode(1),
      createdAt: timestamp,
      updatedAt: timestamp
    }).run();
    return this.require(id);
  }

  private require(id: string): CropSettingsRow {
    const row = this.database.db.select().from(cropSettings).where(eq(cropSettings.id, id)).get();
    if (!row) throw new Error("画面设置不存在");
    return row;
  }

  private toSummary(row: CropSettingsRow): CropSettingsSummary {
    return {
      id: row.id,
      projectId: row.projectId,
      mediaAssetId: row.mediaAssetId,
      aspectRatio: row.aspectRatio,
      cropX: decode(row.cropX),
      cropY: decode(row.cropY),
      cropScale: decode(row.cropScale),
      updatedAt: row.updatedAt
    };
  }
}

function encode(value: number): number {
  return Math.round(value * SCALE_FACTOR);
}

function decode(value: number): number {
  return value / SCALE_FACTOR;
}

function readDefaultAspectRatio(settingsJson: string): AspectRatio {
  try {
    const value = (JSON.parse(settingsJson) as { targetAspectRatio?: unknown }).targetAspectRatio;
    return value === "9:16" || value === "1:1" ? value : "16:9";
  } catch {
    return "16:9";
  }
}

function validateRange(value: number, minimum: number, maximum: number, label: string): void {
  if (!Number.isFinite(value) || value < minimum || value > maximum) {
    throw new Error(`${label}超出范围`);
  }
}
