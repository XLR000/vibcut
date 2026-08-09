import { desc, eq, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { projects, recentProjects, type ProjectRow } from "../db/schema";
import type {
  CreateProjectInput,
  DeleteProjectInput,
  ProjectSettings,
  ProjectSummary,
  ProjectWorkspacePaths
} from "../../src/shared/projects/types";

const DEFAULT_SETTINGS: ProjectSettings = {
  targetAspectRatio: "16:9",
  cloudAiEnabled: false
};

const LEGACY_SETTINGS_DEFAULTS: ProjectSettings = {
  targetAspectRatio: "16:9",
  cloudAiEnabled: true
};

export interface ProjectServiceOptions {
  appDataDir: string;
  database?: AppDatabase;
  now?: () => number;
  idFactory?: () => string;
}

export class ProjectService {
  private readonly appDataDir: string;
  private readonly database: AppDatabase;
  private readonly now: () => number;
  private readonly idFactory: () => string;

  constructor(options: ProjectServiceOptions) {
    this.appDataDir = options.appDataDir;
    this.database =
      options.database ?? createAppDatabase(path.join(options.appDataDir, "vibcut.sqlite"));
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? randomUUID;
  }

  createProject(input: CreateProjectInput = {}): ProjectSummary {
    const id = this.idFactory();
    const timestamp = this.now();
    const name = sanitizeProjectName(input.name ?? "未命名项目");
    const projectPath = path.join(this.appDataDir, "projects", id);
    const settings = { ...DEFAULT_SETTINGS, ...input.settings };

    createProjectWorkspace(projectPath);
    writeProjectMetadata(projectPath, { id, name, settings, createdAt: timestamp });

    const row = {
      id,
      name,
      projectPath,
      settingsJson: JSON.stringify(settings),
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null
    };

    this.database.db.insert(projects).values(row).run();
    this.touchRecentProject(id, timestamp);

    return { ...this.toSummary(row), lastOpenedAt: timestamp };
  }

  openProject(projectId: string): ProjectSummary {
    const row = this.getActiveProjectRow(projectId);
    const timestamp = this.now();
    this.touchRecentProject(projectId, timestamp);
    return { ...this.toSummary(row), lastOpenedAt: timestamp };
  }

  getProject(projectId: string): ProjectSummary {
    return this.toSummary(this.getActiveProjectRow(projectId));
  }

  listRecentProjects(limit = 5): ProjectSummary[] {
    const rows = this.database.db
      .select()
      .from(recentProjects)
      .innerJoin(projects, eq(recentProjects.projectId, projects.id))
      .where(isNull(recentProjects.hiddenAt))
      .orderBy(desc(recentProjects.lastOpenedAt))
      .limit(limit)
      .all();

    return rows
      .filter((row) => row.projects.deletedAt === null)
      .map((row) => ({
        ...this.toSummary(row.projects),
        lastOpenedAt: row.recent_projects.lastOpenedAt
      }));
  }

  removeRecentProject(projectId: string): void {
    this.database.db
      .update(recentProjects)
      .set({ hiddenAt: this.now() })
      .where(eq(recentProjects.projectId, projectId))
      .run();
  }

  deleteProject(input: DeleteProjectInput): void {
    const row = this.getActiveProjectRow(input.projectId);
    const timestamp = this.now();

    this.database.db
      .update(projects)
      .set({ deletedAt: timestamp, updatedAt: timestamp })
      .where(eq(projects.id, input.projectId))
      .run();

    this.removeRecentProject(input.projectId);

    if (input.deleteFiles) {
      fs.rmSync(row.projectPath, { recursive: true, force: true });
    }
  }

  updateSettings(projectId: string, changes: Partial<ProjectSettings>): ProjectSummary {
    const row = this.getActiveProjectRow(projectId);
    const settings = { ...parseSettings(row.settingsJson), ...changes };
    const timestamp = this.now();
    this.database.db.update(projects).set({
      settingsJson: JSON.stringify(settings),
      updatedAt: timestamp
    }).where(eq(projects.id, projectId)).run();
    writeProjectMetadata(row.projectPath, {
      id: row.id,
      name: row.name,
      settings,
      createdAt: row.createdAt
    });
    return this.toSummary({ ...row, settingsJson: JSON.stringify(settings), updatedAt: timestamp });
  }

  getWorkspacePaths(projectPath: string): ProjectWorkspacePaths {
    return getProjectWorkspacePaths(projectPath);
  }

  close(): void {
    this.database.sqlite.close();
  }

  private touchRecentProject(projectId: string, timestamp: number): void {
    this.database.sqlite
      .prepare(
        `INSERT INTO recent_projects (project_id, last_opened_at, hidden_at)
         VALUES (@projectId, @lastOpenedAt, NULL)
         ON CONFLICT(project_id) DO UPDATE SET
           last_opened_at = excluded.last_opened_at,
           hidden_at = NULL`
      )
      .run({ projectId, lastOpenedAt: timestamp });
  }

  private getActiveProjectRow(projectId: string): ProjectRow {
    const row = this.database.db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .get();

    if (!row || row.deletedAt !== null) {
      throw new Error(`Project not found: ${projectId}`);
    }

    return row;
  }

  private toSummary(row: ProjectRow): ProjectSummary {
    return {
      id: row.id,
      name: row.name,
      projectPath: row.projectPath,
      settings: parseSettings(row.settingsJson),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    };
  }
}

function createProjectWorkspace(projectPath: string): void {
  const paths = getProjectWorkspacePaths(projectPath);
  fs.mkdirSync(projectPath, { recursive: true });
  fs.mkdirSync(paths.mediaDir, { recursive: true });
  fs.mkdirSync(paths.analysisDir, { recursive: true });
  fs.mkdirSync(paths.timelinesDir, { recursive: true });
  fs.mkdirSync(paths.exportsDir, { recursive: true });
  fs.mkdirSync(paths.cacheDir, { recursive: true });
}

function getProjectWorkspacePaths(projectPath: string): ProjectWorkspacePaths {
  return {
    mediaDir: path.join(projectPath, "media"),
    analysisDir: path.join(projectPath, "analysis"),
    timelinesDir: path.join(projectPath, "timelines"),
    exportsDir: path.join(projectPath, "exports"),
    cacheDir: path.join(projectPath, "cache")
  };
}

function writeProjectMetadata(
  projectPath: string,
  metadata: { id: string; name: string; settings: ProjectSettings; createdAt: number }
): void {
  fs.writeFileSync(
    path.join(projectPath, "project.json"),
    JSON.stringify(metadata, null, 2),
    "utf8"
  );
}

function sanitizeProjectName(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 80) : "未命名项目";
}

function parseSettings(settingsJson: string): ProjectSettings {
  const parsed = JSON.parse(settingsJson) as Partial<ProjectSettings>;
  return { ...LEGACY_SETTINGS_DEFAULTS, ...parsed };
}
