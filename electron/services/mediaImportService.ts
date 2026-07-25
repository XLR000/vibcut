import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AppDatabase } from "../db/client";
import { mediaAssets, type MediaAssetRow } from "../db/schema";
import { isSupportedMediaExtension } from "../../src/shared/validation/mediaSchemas";
import type {
  ImportMediaInput,
  MediaAssetSummary,
  MediaFileType,
  MediaMetadata,
  RemoveMediaAssetInput
} from "../../src/shared/media/types";
import { ProjectService } from "./projectService";

const MIME_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".srt": "text/srt",
  ".vtt": "text/vtt"
};

export interface MediaImportServiceOptions {
  database: AppDatabase;
  projectService: ProjectService;
  now?: () => number;
  idFactory?: () => string;
  probeMedia?: (filePath: string) => Promise<MediaMetadata>;
}

export class MediaImportService {
  private readonly database: AppDatabase;
  private readonly projectService: ProjectService;
  private readonly now: () => number;
  private readonly idFactory: () => string;
  private readonly probeMedia: ((filePath: string) => Promise<MediaMetadata>) | null;

  constructor(options: MediaImportServiceOptions) {
    this.database = options.database;
    this.projectService = options.projectService;
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? randomUUID;
    this.probeMedia = options.probeMedia ?? null;
  }

  async importFiles(input: ImportMediaInput): Promise<MediaAssetSummary[]> {
    const project = this.projectService.getProject(input.projectId);
    const workspacePaths = this.projectService.getWorkspacePaths(project.projectPath);
    const candidates = input.filePaths.map((filePath) => {
      const sourcePath = path.resolve(filePath);
      const stats = fs.statSync(sourcePath);

      if (!stats.isFile()) {
        throw new Error(`不是可导入文件：${sourcePath}`);
      }

      const extension = path.extname(sourcePath).toLowerCase();
      if (!isSupportedMediaExtension(extension)) {
        throw new Error("仅支持 MP4、MOV、SRT、VTT 文件");
      }

      const id = this.idFactory();
      const fileName = path.basename(sourcePath);
      const workingCopyPath = path.join(workspacePaths.mediaDir, `${id}${extension}`);
      return {
        id,
        projectId: input.projectId,
        sourcePath,
        workingCopyPath,
        fileName,
        fileType: getFileType(extension),
        mimeType: MIME_TYPES[extension] ?? "application/octet-stream",
        sizeBytes: stats.size
      };
    });
    const metadata = await Promise.all(
      candidates.map((candidate) =>
        candidate.fileType === "video" && this.probeMedia
          ? this.probeMedia(candidate.sourcePath)
          : Promise.resolve<MediaMetadata | null>(null)
      )
    );
    const existingDurationMs = this.database.db
      .select({ durationMs: mediaAssets.durationMs })
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.projectId, input.projectId),
          eq(mediaAssets.fileType, "video")
        )
      )
      .all()
      .reduce((total, item) => total + (item.durationMs ?? 0), 0);
    const importedDurationMs = metadata.reduce(
      (total, item) => total + (item?.durationMs ?? 0),
      0
    );
    if (existingDurationMs + importedDurationMs > 30 * 60 * 1_000) {
      throw new Error("视频总时长超过 30 分钟，请拆分后导入");
    }
    const rows = candidates.map((candidate, index): MediaAssetRow => {
      const itemMetadata = metadata[index];
      return {
        id: candidate.id,
        projectId: candidate.projectId,
        sourcePath: candidate.sourcePath,
        workingCopyPath: candidate.workingCopyPath,
        fileName: candidate.fileName,
        fileType: candidate.fileType,
        mimeType: candidate.mimeType,
        sizeBytes: candidate.sizeBytes,
        durationMs: itemMetadata?.durationMs ?? null,
        resolutionJson:
          itemMetadata?.width && itemMetadata.height
            ? JSON.stringify({ width: itemMetadata.width, height: itemMetadata.height })
            : null,
        createdAt: this.now()
      };
    });

    const copiedPaths: string[] = [];
    try {
      for (const row of rows) {
        fs.copyFileSync(row.sourcePath, row.workingCopyPath, fs.constants.COPYFILE_EXCL);
        copiedPaths.push(row.workingCopyPath);
      }

      this.database.db.transaction((transaction) => {
        for (const row of rows) {
          transaction.insert(mediaAssets).values(row).run();
        }
      });
    } catch (error) {
      for (const copiedPath of copiedPaths) {
        fs.rmSync(copiedPath, { force: true });
      }

      throw error;
    }

    return rows.map(toSummary);
  }

  listProjectAssets(projectId: string): MediaAssetSummary[] {
    return this.database.db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.projectId, projectId))
      .all()
      .map(toSummary);
  }

  getAsset(input: RemoveMediaAssetInput): MediaAssetSummary {
    const row = this.database.db
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, input.assetId), eq(mediaAssets.projectId, input.projectId)))
      .get();
    if (!row) {
      throw new Error("项目中不存在该素材");
    }
    return toSummary(row);
  }

  getAssetById(assetId: string): MediaAssetSummary | null {
    const row = this.database.db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, assetId))
      .get();
    return row ? toSummary(row) : null;
  }

  removeAsset(input: RemoveMediaAssetInput): void {
    const project = this.projectService.getProject(input.projectId);
    const workspacePaths = this.projectService.getWorkspacePaths(project.projectPath);
    const row = this.database.db
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, input.assetId), eq(mediaAssets.projectId, input.projectId)))
      .get();

    if (!row) {
      throw new Error("项目中不存在该素材");
    }

    const workingCopyPath = path.resolve(row.workingCopyPath);
    if (
      workingCopyPath === path.resolve(row.sourcePath) ||
      !isPathInside(workspacePaths.mediaDir, workingCopyPath)
    ) {
      throw new Error("工作副本路径异常，已阻止删除");
    }

    fs.rmSync(workingCopyPath, { force: true });
    this.database.db.delete(mediaAssets).where(eq(mediaAssets.id, row.id)).run();
  }
}

function isPathInside(parentPath: string, childPath: string): boolean {
  const relativePath = path.relative(path.resolve(parentPath), childPath);
  return relativePath.length > 0 && !relativePath.startsWith("..") && !path.isAbsolute(relativePath);
}

function getFileType(extension: string): MediaFileType {
  return extension === ".mp4" || extension === ".mov" ? "video" : "subtitle";
}

function toSummary(row: MediaAssetRow): MediaAssetSummary {
  const resolution = parseResolution(row.resolutionJson);
  return {
    id: row.id,
    projectId: row.projectId,
    sourcePath: row.sourcePath,
    workingCopyPath: row.workingCopyPath,
    fileName: row.fileName,
    fileType: row.fileType,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    durationMs: row.durationMs,
    width: resolution?.width ?? null,
    height: resolution?.height ?? null,
    createdAt: row.createdAt
  };
}

function parseResolution(value: string | null): { width: number; height: number } | null {
  if (!value) {
    return null;
  }

  const parsed = JSON.parse(value) as { width?: unknown; height?: unknown };
  return typeof parsed.width === "number" && typeof parsed.height === "number"
    ? { width: parsed.width, height: parsed.height }
    : null;
}
