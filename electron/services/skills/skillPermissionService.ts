import { and, desc, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type {
  SkillBlockedAction,
  SkillFileAccess,
  SkillInvocationStatus,
  SkillInvocationSummary,
  SkillPermission
} from "../../../src/shared/skills/types";
import type { AppDatabase } from "../../db/client";
import {
  agentRuns,
  agentRunSteps,
  mediaAssets,
  skillInvocations,
  skillPackages,
  type SkillInvocationRow
} from "../../db/schema";
import { createDeclaredFileAccesses, resolveInvocationFileAccesses } from "./skillFileAccess";
import { parseSkillScriptOutput, sanitizeSkillScriptError } from "./skillScriptContract";
import type { SelectedSkill } from "./skillSelector";

export class SkillPermissionService {
  constructor(
    private readonly database: AppDatabase,
    private readonly now: () => number = Date.now,
    private readonly idFactory: () => string = randomUUID
  ) {}

  createInvocation(input: {
    runId: string;
    projectId: string;
    mediaAssetId: string;
    selection: SelectedSkill;
  }): SkillInvocationSummary {
    const timestamp = this.now();
    const status: SkillInvocationStatus = input.selection.blockedActions.length > 0
      ? "blocked"
      : input.selection.hasScripts
        ? "awaiting_permission"
        : "running";
    const id = this.idFactory();
    const fileAccesses = this.resolveFileAccesses(input.mediaAssetId, input.selection.fileAccesses);
    this.database.db.insert(skillInvocations).values({
      id,
      runId: input.runId,
      projectId: input.projectId,
      mediaAssetId: input.mediaAssetId,
      skillPackageId: input.selection.packageId,
      skillName: input.selection.name,
      skillContent: input.selection.content,
      triggerType: input.selection.triggerType,
      status,
      permissionsJson: JSON.stringify({
        permissions: input.selection.permissions,
        fileAccesses
      }),
      blockedActionsJson: JSON.stringify(input.selection.blockedActions),
      permissionGranted: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      endedAt: status === "blocked" ? timestamp : null
    }).run();
    return this.toSummary(this.require(id));
  }

  getForRun(runId: string): SkillInvocationSummary | null {
    const row = this.database.db.select().from(skillInvocations)
      .where(eq(skillInvocations.runId, runId)).get();
    return row ? this.toSummary(row) : null;
  }

  getPending(projectId: string, mediaAssetId: string): SkillInvocationSummary | null {
    const row = this.database.db.select().from(skillInvocations).where(and(
      eq(skillInvocations.projectId, projectId),
      eq(skillInvocations.mediaAssetId, mediaAssetId),
      eq(skillInvocations.status, "awaiting_permission")
    )).orderBy(desc(skillInvocations.updatedAt)).get();
    return row ? this.toSummary(row) : null;
  }

  decide(projectId: string, invocationId: string, allow: boolean): SkillInvocationSummary {
    const row = this.require(invocationId);
    if (row.projectId !== projectId) throw new Error("权限请求不属于当前项目");
    if (row.status !== "awaiting_permission") throw new Error("该权限请求已处理");
    const run = this.database.db.select().from(agentRuns).where(eq(agentRuns.id, row.runId)).get();
    if (!run || run.projectId !== projectId) throw new Error("权限请求不属于当前项目");
    const timestamp = this.now();
    this.database.db.transaction((transaction) => {
      transaction.update(skillInvocations).set({
        status: allow ? "running" : "denied",
        permissionGranted: allow ? 1 : 0,
        updatedAt: timestamp,
        endedAt: allow ? null : timestamp
      }).where(eq(skillInvocations.id, invocationId)).run();
      transaction.update(agentRuns).set({
        status: allow ? "queued" : "cancelled",
        errorMessage: allow ? null : "用户拒绝了 Skill scripts 权限",
        updatedAt: timestamp,
        completedAt: allow ? null : timestamp
      }).where(eq(agentRuns.id, row.runId)).run();
      if (!allow) {
        transaction.update(agentRunSteps).set({
          status: "cancelled",
          message: "用户拒绝了 Skill scripts 权限",
          endedAt: timestamp,
          updatedAt: timestamp
        }).where(and(
          eq(agentRunSteps.runId, row.runId),
          inArray(agentRunSteps.status, ["queued", "running"])
        )).run();
      }
    });
    return this.toSummary(this.require(invocationId));
  }

  completeRun(runId: string, status: Extract<SkillInvocationStatus, "succeeded" | "failed" | "cancelled">): void {
    const row = this.database.db.select().from(skillInvocations)
      .where(eq(skillInvocations.runId, runId)).get();
    if (!row || row.status === "denied" || row.status === "blocked") return;
    const timestamp = this.now();
    this.database.db.update(skillInvocations).set({ status, updatedAt: timestamp, endedAt: timestamp })
      .where(eq(skillInvocations.id, row.id)).run();
  }

  getContent(runId: string): string {
    return this.database.db.select({ content: skillInvocations.skillContent }).from(skillInvocations)
      .where(eq(skillInvocations.runId, runId)).get()?.content ?? "";
  }

  private require(invocationId: string): SkillInvocationRow {
    const row = this.database.db.select().from(skillInvocations)
      .where(eq(skillInvocations.id, invocationId)).get();
    if (!row) throw new Error("Skill 权限请求不存在");
    return row;
  }

  private resolveFileAccesses(mediaAssetId: string, accesses: SkillFileAccess[]): SkillFileAccess[] {
    const asset = this.database.db.select({ fileName: mediaAssets.fileName }).from(mediaAssets)
      .where(eq(mediaAssets.id, mediaAssetId)).get();
    return resolveInvocationFileAccesses(accesses, asset?.fileName);
  }

  private toSummary(row: SkillInvocationRow): SkillInvocationSummary {
    const permissionSnapshot = parsePermissionSnapshot(row.permissionsJson);
    const fileAccesses = permissionSnapshot.legacy
      ? this.resolveLegacyFileAccesses(row, permissionSnapshot.permissions)
      : permissionSnapshot.fileAccesses;
    return {
      id: row.id,
      runId: row.runId,
      projectId: row.projectId,
      mediaAssetId: row.mediaAssetId,
      skillPackageId: row.skillPackageId,
      skillName: row.skillName,
      triggerType: row.triggerType,
      status: row.status,
      permissions: permissionSnapshot.permissions,
      fileAccesses,
      blockedActions: parseJson<SkillBlockedAction[]>(row.blockedActionsJson, []),
      permissionGranted: row.permissionGranted === null ? null : row.permissionGranted === 1,
      scriptExecuted: hasValidatedScriptOutput(row.scriptOutputJson),
      scriptError: row.scriptError === null ? null : sanitizeSkillScriptError(new Error(row.scriptError)),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    };
  }

  private resolveLegacyFileAccesses(
    row: SkillInvocationRow,
    permissions: SkillPermission[]
  ): SkillFileAccess[] {
    const packageRow = row.skillPackageId
      ? this.database.db.select({ fileTreeJson: skillPackages.fileTreeJson }).from(skillPackages)
        .where(eq(skillPackages.id, row.skillPackageId)).get()
      : null;
    const fileTree = parseJson<string[]>(packageRow?.fileTreeJson ?? "[]", []);
    const declared = createDeclaredFileAccesses(permissions, fileTree);
    if (permissions.includes("shell") && !declared.some((access) => access.scope === "skill_package")) {
      declared.push({ scope: "skill_package", mode: "execute", path: "scripts/*" });
    }
    return this.resolveFileAccesses(row.mediaAssetId, declared);
  }
}

function hasValidatedScriptOutput(value: string | null): boolean {
  if (value === null) return false;
  try {
    parseSkillScriptOutput(value);
    return true;
  } catch {
    return false;
  }
}

function parsePermissionSnapshot(value: string): {
  permissions: SkillPermission[];
  fileAccesses: SkillFileAccess[];
  legacy: boolean;
} {
  const parsed = parseJson<unknown>(value, null);
  if (Array.isArray(parsed)) {
    return { permissions: parsed as SkillPermission[], fileAccesses: [], legacy: true };
  }
  if (parsed && typeof parsed === "object" && "permissions" in parsed && "fileAccesses" in parsed) {
    const snapshot = parsed as { permissions: SkillPermission[]; fileAccesses: SkillFileAccess[] };
    return { permissions: snapshot.permissions, fileAccesses: snapshot.fileAccesses, legacy: false };
  }
  return { permissions: [], fileAccesses: [], legacy: false };
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
