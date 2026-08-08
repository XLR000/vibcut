import fs from "node:fs";
import path from "node:path";

export interface TargetSafety {
  overwriteExisting: boolean;
  existingFingerprint: string | null;
}

export function validateOutputPath(
  requestedPath: string,
  sourcePath: string,
  workingCopyPath: string,
  overwriteExisting: boolean
): { outputPath: string; safety: TargetSafety } {
  const outputPath = path.resolve(requestedPath.trim());
  if (path.extname(outputPath).toLowerCase() !== ".mp4") throw new Error("导出文件必须是 MP4");
  if (sameFile(outputPath, sourcePath) || sameFile(outputPath, workingCopyPath)) {
    throw new Error("不能覆盖源素材或工作副本");
  }
  const parent = path.dirname(outputPath);
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) throw new Error("导出目录不存在");
  try {
    fs.accessSync(parent, fs.constants.W_OK);
  } catch {
    throw new Error("导出目录不可写");
  }
  if (fs.existsSync(outputPath) && !overwriteExisting) throw new Error("目标文件已存在，请确认覆盖");
  return {
    outputPath,
    safety: {
      overwriteExisting,
      existingFingerprint: fileFingerprint(outputPath)
    }
  };
}

export function finalizeOutput(input: {
  tempOutputPath: string;
  outputPath: string;
  sourcePaths: string[];
  safety: TargetSafety;
}): void {
  if (input.sourcePaths.some((sourcePath) => sameFile(input.outputPath, sourcePath))) {
    throw new Error("导出目标与源素材指向同一文件，已阻止覆盖");
  }
  const currentFingerprint = fileFingerprint(input.outputPath);
  if (!input.safety.existingFingerprint) {
    if (currentFingerprint) throw new Error("目标文件在导出期间出现，已停止以避免未经确认的覆盖");
    linkWithoutOverwrite(input.tempOutputPath, input.outputPath);
    return;
  }
  if (!input.safety.overwriteExisting) throw new Error("缺少覆盖目标文件的确认");
  if (currentFingerprint && currentFingerprint !== input.safety.existingFingerprint) {
    throw new Error("目标文件在导出期间发生变化，已停止以保护现有文件");
  }
  if (!currentFingerprint) {
    linkWithoutOverwrite(input.tempOutputPath, input.outputPath);
    return;
  }

  const backupPath = `${input.tempOutputPath}.previous`;
  fs.renameSync(input.outputPath, backupPath);
  try {
    if (fileFingerprint(backupPath) !== input.safety.existingFingerprint) {
      throw new Error("目标文件在最终写入前发生变化");
    }
    linkWithoutOverwrite(input.tempOutputPath, input.outputPath);
    fs.rmSync(backupPath, { force: true });
  } catch (error) {
    if (!fs.existsSync(input.outputPath)) fs.renameSync(backupPath, input.outputPath);
    throw error;
  }
}

function linkWithoutOverwrite(tempOutputPath: string, outputPath: string): void {
  try {
    fs.linkSync(tempOutputPath, outputPath);
    fs.rmSync(tempOutputPath, { force: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error("目标文件在导出期间出现，已停止以避免未经确认的覆盖");
    }
    throw error;
  }
}

function sameFile(leftPath: string, rightPath: string): boolean {
  try {
    const left = fs.statSync(leftPath, { bigint: true });
    const right = fs.statSync(rightPath, { bigint: true });
    return left.dev === right.dev && left.ino === right.ino;
  } catch {
    return false;
  }
}

function fileFingerprint(filePath: string): string | null {
  try {
    const stats = fs.statSync(filePath, { bigint: true });
    return `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeNs}`;
  } catch {
    return null;
  }
}
