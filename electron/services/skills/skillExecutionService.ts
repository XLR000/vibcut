import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { SkillPermission } from "../../../src/shared/skills/types";
import type { AppDatabase } from "../../db/client";
import {
  agentRuns,
  mediaAssets,
  projects,
  skillInvocations,
  skillPackages
} from "../../db/schema";
import {
  parseSkillScriptOutput,
  sanitizeSkillScriptError,
  serializeSkillScriptInput,
  SKILL_SCRIPT_ENTRYPOINT,
  type SkillScriptInputV1,
  type SkillScriptOutputV1
} from "./skillScriptContract";
import { runSkillScript, type SkillScriptRunner } from "./skillScriptRunner";

export interface ExecuteSkillInput {
  runId: string;
  instruction: string;
  transcript: TranscriptSummary;
  signal?: AbortSignal;
}

export interface SkillExecutionServiceOptions {
  database: AppDatabase;
  runner?: SkillScriptRunner;
  now?: () => number;
}

export class SkillExecutionService {
  private readonly runner: SkillScriptRunner;
  private readonly now: () => number;

  constructor(private readonly options: SkillExecutionServiceOptions) {
    this.runner = options.runner ?? runSkillScript;
    this.now = options.now ?? Date.now;
  }

  async execute(input: ExecuteSkillInput): Promise<SkillScriptOutputV1> {
    const invocation = this.options.database.db.select().from(skillInvocations)
      .where(eq(skillInvocations.runId, input.runId)).get();
    if (!invocation) throw new Error("Skill 调用上下文不一致");

    try {
      const run = this.options.database.db.select().from(agentRuns)
        .where(eq(agentRuns.id, input.runId)).get();
      const project = this.options.database.db.select().from(projects)
        .where(eq(projects.id, invocation.projectId)).get();
      const mediaAsset = this.options.database.db.select().from(mediaAssets)
        .where(eq(mediaAssets.id, invocation.mediaAssetId)).get();
      if (!run || !project || !mediaAsset
        || run.projectId !== invocation.projectId
        || run.mediaAssetId !== invocation.mediaAssetId
        || run.transcriptId !== input.transcript.id
        || input.transcript.projectId !== invocation.projectId
        || input.transcript.mediaAssetId !== invocation.mediaAssetId) {
        throw new Error("Skill 调用上下文不一致");
      }
      if (run.status !== "running" || invocation.status !== "running" || invocation.permissionGranted !== 1) {
        throw new Error("尚未获得本次执行授权");
      }

      const skillPackage = invocation.skillPackageId === null
        ? null
        : this.options.database.db.select().from(skillPackages).where(eq(
          skillPackages.id,
          invocation.skillPackageId
        )).get();
      if (!skillPackage || skillPackage.deletedAt !== null || skillPackage.enabled !== 1) {
        throw new Error("Skill 已卸载或安装文件丢失");
      }

      const projectRoot = canonicalPath(project.projectPath, "Skill 调用上下文不一致");
      const skillRoot = canonicalPath(skillPackage.installPath, "Skill 已卸载或安装文件丢失");
      const workingCopyPath = canonicalPath(mediaAsset.workingCopyPath, "Skill 调用上下文不一致");
      const mediaRoot = canonicalPath(path.join(projectRoot, "media"), "Skill 调用上下文不一致");
      const scriptPath = path.join(skillRoot, SKILL_SCRIPT_ENTRYPOINT);
      if (!isStrictInside(mediaRoot, workingCopyPath)) throw new Error("Skill 调用上下文不一致");
      if (!fs.existsSync(scriptPath)) throw new Error("Skill 已卸载或安装文件丢失");

      const permissions = parsePermissions(invocation.permissionsJson);
      const outputDirectory = permissions.includes("write_project_files")
        ? createOutputDirectory(projectRoot, invocation.id)
        : null;
      if (outputDirectory !== null) revalidateOutputDirectory(projectRoot, outputDirectory);
      const payload: SkillScriptInputV1 = {
        schemaVersion: 1,
        invocationId: invocation.id,
        instruction: input.instruction,
        media: { fileName: mediaAsset.fileName, workingCopyPath },
        transcript: {
          language: input.transcript.language,
          segments: input.transcript.segments.map(({ startMs, endMs, text }) => ({ startMs, endMs, text }))
        },
        outputDirectory
      };
      const commandResult = await this.runner({
        projectRoot,
        skillRoot,
        scriptPath,
        workingCopyPath,
        outputDirectory,
        allowNetwork: permissions.includes("network") || permissions.includes("external_api"),
        stdin: serializeSkillScriptInput(payload),
        signal: input.signal
      });
      const result = parseSkillScriptOutput(commandResult.stdout);
      this.options.database.db.update(skillInvocations).set({
        scriptOutputJson: JSON.stringify(result),
        scriptError: null,
        updatedAt: this.now()
      }).where(eq(skillInvocations.id, invocation.id)).run();
      return result;
    } catch (error) {
      const scriptError = sanitizeSkillScriptError(error);
      this.options.database.db.update(skillInvocations).set({
        scriptOutputJson: null,
        scriptError,
        updatedAt: this.now()
      }).where(eq(skillInvocations.id, invocation.id)).run();
      throw new Error(scriptError);
    }
  }
}

function parsePermissions(value: string): SkillPermission[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed as SkillPermission[];
    if (parsed && typeof parsed === "object" && "permissions" in parsed) {
      const permissions = (parsed as { permissions: unknown }).permissions;
      return Array.isArray(permissions) ? permissions as SkillPermission[] : [];
    }
  } catch {
    // A malformed snapshot has no permissions and therefore cannot grant writes or networking.
  }
  return [];
}

function canonicalPath(candidate: string, message: string): string {
  try {
    if (fs.lstatSync(candidate).isSymbolicLink()) throw new Error(message);
    return fs.realpathSync(candidate);
  } catch {
    throw new Error(message);
  }
}

function createOutputDirectory(projectRoot: string, invocationId: string): string {
  const analysisDirectory = ensureSafeProjectDirectory(projectRoot, projectRoot, "analysis");
  const outputRoot = ensureSafeProjectDirectory(projectRoot, analysisDirectory, "skill-runs");
  const outputDirectory = path.join(outputRoot, invocationId);
  if (!isStrictInside(outputRoot, outputDirectory)) {
    throw new Error("Skill 调用上下文不一致");
  }
  return ensureSafeProjectDirectory(projectRoot, outputRoot, invocationId);
}

function ensureSafeProjectDirectory(projectRoot: string, parent: string, name: string): string {
  const candidate = path.join(parent, name);
  if (!isStrictInside(parent, candidate) || !isStrictInside(projectRoot, candidate)) {
    throw new Error("Skill 调用上下文不一致");
  }

  try {
    const stats = fs.lstatSync(candidate);
    if (!stats.isDirectory() || stats.isSymbolicLink()) {
      throw new Error("Skill 调用上下文不一致");
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    fs.mkdirSync(candidate);
  }

  const canonicalDirectory = canonicalPath(candidate, "Skill 调用上下文不一致");
  if (!isStrictInside(parent, canonicalDirectory) || !isStrictInside(projectRoot, canonicalDirectory)) {
    throw new Error("Skill 调用上下文不一致");
  }
  return canonicalDirectory;
}

function revalidateOutputDirectory(projectRoot: string, outputDirectory: string): void {
  const analysisDirectory = requireSafeProjectDirectory(projectRoot, projectRoot, "analysis");
  const outputRoot = requireSafeProjectDirectory(projectRoot, analysisDirectory, "skill-runs");
  const invocationDirectory = requireSafeProjectDirectory(
    projectRoot,
    outputRoot,
    path.basename(outputDirectory)
  );
  if (invocationDirectory !== outputDirectory) throw new Error("Skill 调用上下文不一致");
}

function requireSafeProjectDirectory(projectRoot: string, parent: string, name: string): string {
  const candidate = path.join(parent, name);
  if (!isStrictInside(parent, candidate) || !isStrictInside(projectRoot, candidate)) {
    throw new Error("Skill 调用上下文不一致");
  }
  const stats = fs.lstatSync(candidate);
  if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error("Skill 调用上下文不一致");
  const canonicalDirectory = canonicalPath(candidate, "Skill 调用上下文不一致");
  if (!isStrictInside(parent, canonicalDirectory) || !isStrictInside(projectRoot, canonicalDirectory)) {
    throw new Error("Skill 调用上下文不一致");
  }
  return canonicalDirectory;
}

function isStrictInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}
