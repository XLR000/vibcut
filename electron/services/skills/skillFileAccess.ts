import path from "node:path";
import type { SkillFileAccess, SkillPermission } from "../../../src/shared/skills/types";

export function createDeclaredFileAccesses(
  permissions: SkillPermission[],
  fileTree: string[]
): SkillFileAccess[] {
  const accesses: SkillFileAccess[] = fileTree.filter((file) => file.startsWith("scripts/"))
    .map((file) => ({ scope: "skill_package", mode: "execute", path: file }));
  if (permissions.includes("read_project_files")) {
    accesses.unshift({ scope: "project_copy", mode: "read", path: "当前项目工作副本" });
  }
  if (permissions.includes("write_project_files")) {
    accesses.unshift({ scope: "project_copy", mode: "write", path: "当前项目工作副本" });
  }
  return accesses;
}

export function resolveInvocationFileAccesses(
  accesses: SkillFileAccess[],
  mediaFileName: string | undefined
): SkillFileAccess[] {
  return accesses.map((access) => access.scope === "project_copy"
    ? { ...access, path: `项目副本/${path.basename(mediaFileName ?? "当前素材")}` }
    : { ...access, path: `Skill 包/${access.path}` });
}
