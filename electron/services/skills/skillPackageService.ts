import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import type {
  InstalledSkillSummary,
  SkillBlockedAction,
  SkillDetail,
  SkillPermission,
  SkillSourceType
} from "../../../src/shared/skills/types";
import type { AppDatabase } from "../../db/client";
import { skillPackages, type SkillPackageRow } from "../../db/schema";
import { createDeclaredFileAccesses } from "./skillFileAccess";
import { parseSkillSource } from "./skillPackageParser";

export class SkillPackageService {
  private readonly skillsRoot: string;

  constructor(
    private readonly database: AppDatabase,
    appDataDir: string,
    private readonly now: () => number = Date.now,
    private readonly idFactory: () => string = randomUUID,
    private readonly removeDirectory: (target: string) => void = (target) => {
      fs.rmSync(target, { recursive: true, force: true });
    }
  ) {
    this.skillsRoot = path.join(appDataDir, "skills");
    fs.mkdirSync(this.skillsRoot, { recursive: true });
    this.recoverInterruptedRemovals();
  }

  list(): InstalledSkillSummary[] {
    return this.database.db.select().from(skillPackages)
      .where(isNull(skillPackages.deletedAt)).orderBy(asc(skillPackages.name)).all()
      .map(toSummary);
  }

  getDetail(skillId: string): SkillDetail {
    const row = this.requireInstalled(skillId);
    const skillMdPath = path.join(row.installPath, "SKILL.md");
    if (!fs.existsSync(skillMdPath)) throw new Error("Skill 安装文件已丢失，请卸载后重新导入");
    return { ...toSummary(row), content: fs.readFileSync(skillMdPath, "utf8") };
  }

  import(sourcePath: string, sourceType: SkillSourceType): InstalledSkillSummary {
    const parsed = parseSkillSource(sourcePath, sourceType);
    const duplicate = this.database.db.select({ id: skillPackages.id }).from(skillPackages)
      .where(and(eq(skillPackages.name, parsed.name), isNull(skillPackages.deletedAt))).get();
    if (duplicate) throw new Error(`已安装同名 Skill：${parsed.name}`);
    const id = this.idFactory();
    const timestamp = this.now();
    const installPath = path.join(this.skillsRoot, `${slug(parsed.name)}-${id.slice(0, 8)}`);
    const stagingPath = path.join(this.skillsRoot, `.install-${id}`);
    try {
      writeFiles(stagingPath, parsed.files);
      fs.renameSync(stagingPath, installPath);
      this.database.db.insert(skillPackages).values({
        id,
        name: parsed.name,
        description: parsed.description,
        version: parsed.version,
        sourceType,
        installPath,
        manifestJson: JSON.stringify(parsed.manifest),
        permissionsJson: JSON.stringify(parsed.permissions),
        blockedActionsJson: JSON.stringify(parsed.blockedActions),
        fileTreeJson: JSON.stringify(parsed.fileTree),
        enabled: 1,
        hasScripts: parsed.hasScripts ? 1 : 0,
        createdAt: timestamp,
        updatedAt: timestamp,
        deletedAt: null
      }).run();
    } catch (error) {
      fs.rmSync(stagingPath, { recursive: true, force: true });
      fs.rmSync(installPath, { recursive: true, force: true });
      throw error;
    }
    return toSummary(this.requireInstalled(id));
  }

  setEnabled(skillId: string, enabled: boolean): InstalledSkillSummary {
    this.requireInstalled(skillId);
    this.database.db.update(skillPackages).set({ enabled: enabled ? 1 : 0, updatedAt: this.now() })
      .where(eq(skillPackages.id, skillId)).run();
    return toSummary(this.requireInstalled(skillId));
  }

  uninstall(skillId: string): void {
    const row = this.requireInstalled(skillId);
    const trashPath = `${row.installPath}.removing-${this.idFactory()}`;
    const exists = fs.existsSync(row.installPath);
    if (exists) fs.renameSync(row.installPath, trashPath);
    try {
      const timestamp = this.now();
      this.database.db.update(skillPackages).set({ enabled: 0, deletedAt: timestamp, updatedAt: timestamp })
        .where(eq(skillPackages.id, skillId)).run();
    } catch (error) {
      if (exists && fs.existsSync(trashPath)) fs.renameSync(trashPath, row.installPath);
      throw error;
    }
    if (exists) {
      try {
        this.removeDirectory(trashPath);
      } catch {
        // The soft-delete is complete; stale removal folders are retried on startup.
      }
    }
  }

  listSelectable(): SkillDetail[] {
    return this.list().filter((skill) => skill.enabled).map((skill) => this.getDetail(skill.id));
  }

  private requireInstalled(skillId: string): SkillPackageRow {
    const row = this.database.db.select().from(skillPackages)
      .where(and(eq(skillPackages.id, skillId), isNull(skillPackages.deletedAt))).get();
    if (!row) throw new Error("Skill 不存在或已卸载");
    return row;
  }

  private recoverInterruptedRemovals(): void {
    for (const entry of fs.readdirSync(this.skillsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.includes(".removing-")) continue;
      const trashPath = path.join(this.skillsRoot, entry.name);
      const installPath = trashPath.slice(0, trashPath.lastIndexOf(".removing-"));
      const row = this.database.db.select({ deletedAt: skillPackages.deletedAt }).from(skillPackages)
        .where(eq(skillPackages.installPath, installPath)).get();
      try {
        if (row?.deletedAt === null && !fs.existsSync(installPath)) {
          fs.renameSync(trashPath, installPath);
        } else {
          this.removeDirectory(trashPath);
        }
      } catch {
        // Recovery is retried on the next startup and must not block this one.
      }
    }
  }
}

function writeFiles(root: string, files: Map<string, Uint8Array>): void {
  fs.mkdirSync(root, { recursive: true });
  for (const [relative, data] of files) {
    const destination = path.join(root, ...relative.split("/"));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, data, { flag: "wx" });
  }
}

function toSummary(row: SkillPackageRow): InstalledSkillSummary {
  const permissions = parseJson<SkillPermission[]>(row.permissionsJson, []);
  const fileTree = parseJson<string[]>(row.fileTreeJson, []);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    version: row.version,
    sourceType: row.sourceType,
    enabled: row.enabled === 1,
    hasScripts: row.hasScripts === 1,
    permissions,
    fileAccesses: createDeclaredFileAccesses(permissions, fileTree),
    blockedActions: parseJson<SkillBlockedAction[]>(row.blockedActionsJson, []),
    fileTree,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function slug(name: string): string {
  const value = name.normalize("NFKC").toLowerCase()
    .replace(/[^a-z0-9\u3400-\u9fff]+/gu, "-").replace(/^-+|-+$/gu, "");
  return value.slice(0, 48) || "skill";
}
