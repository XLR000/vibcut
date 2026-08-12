import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase } from "./client";

let tempDir: string;
let databasePath: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-skill-invocation-migration-"));
  databasePath = path.join(tempDir, "legacy.sqlite");

  const legacyDatabase = new Database(databasePath);
  legacyDatabase.exec(`
    CREATE TABLE skill_invocations (
      id TEXT PRIMARY KEY NOT NULL,
      run_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      media_asset_id TEXT NOT NULL,
      skill_package_id TEXT,
      skill_name TEXT NOT NULL,
      skill_content TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      status TEXT NOT NULL,
      permissions_json TEXT NOT NULL,
      blocked_actions_json TEXT NOT NULL,
      permission_granted INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      ended_at INTEGER
    );
    INSERT INTO skill_invocations VALUES (
      'legacy-invocation', 'run-1', 'project-1', 'media-1', NULL,
      'Legacy Skill', 'legacy rules', 'explicit', 'succeeded', '[]', '[]',
      1, 100, 100, 100
    );
  `);
  legacyDatabase.close();
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("skill invocation migration", () => {
  it("adds script result columns to legacy rows without losing them on repeat", () => {
    const firstOpen = createAppDatabase(databasePath);
    firstOpen.sqlite.close();

    const database = createAppDatabase(databasePath);
    const columnNames = (database.sqlite.prepare("PRAGMA table_info(skill_invocations)")
      .all() as Array<{ name: string }>).map((column) => column.name);
    const savedInvocation = database.sqlite.prepare(`
      SELECT id, script_output_json, script_error
      FROM skill_invocations
      WHERE id = ?
    `).get("legacy-invocation");

    expect(columnNames).toEqual(expect.arrayContaining([
      "script_output_json",
      "script_error"
    ]));
    expect(savedInvocation).toEqual({
      id: "legacy-invocation",
      script_output_json: null,
      script_error: null
    });

    database.sqlite.close();
  });
});
