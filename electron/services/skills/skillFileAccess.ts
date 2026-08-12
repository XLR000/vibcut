import path from "node:path";
import type { SkillFileAccess, SkillPermission } from "../../../src/shared/skills/types";

export const SKILL_OUTPUT_DECLARED_PATH = "本次 Skill 独立输出目录";
export const SKILL_OUTPUT_LOGICAL_PATH = "项目分析/Skill 输出/本次调用";

export function createDeclaredFileAccesses(
  permissions: SkillPermission[],
  fileTree: string[]
): SkillFileAccess[] {
  const accesses: SkillFileAccess[] = [];
  if (permissions.includes("read_project_files")) {
    accesses.push({ scope: "project_copy", mode: "read", path: "当前项目工作副本" });
  }
  if (permissions.includes("write_project_files")) {
    accesses.push({ scope: "skill_output", mode: "write", path: SKILL_OUTPUT_DECLARED_PATH });
  }
  accesses.push(...fileTree.filter((file) => file.startsWith("scripts/"))
    .map((file): SkillFileAccess => ({ scope: "skill_package", mode: "execute", path: file })));
  return accesses;
}

export function resolveInvocationFileAccesses(
  accesses: SkillFileAccess[],
  mediaFileName: string | undefined
): SkillFileAccess[] {
  return accesses.map((access) => {
    if (access.scope === "project_copy") {
      return { ...access, path: `项目副本/${path.basename(mediaFileName ?? "当前素材")}` };
    }
    if (access.scope === "skill_output") {
      return { ...access, path: SKILL_OUTPUT_LOGICAL_PATH };
    }
    return { ...access, path: `Skill 包/${access.path}` };
  });
}

export function normalizeInvocationFileAccesses(
  accesses: readonly SkillFileAccess[]
): SkillFileAccess[] {
  return accesses.map((access) => access.mode === "write"
    ? { scope: "skill_output", mode: "write", path: SKILL_OUTPUT_LOGICAL_PATH }
    : access);
}
