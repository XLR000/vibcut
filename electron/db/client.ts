import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import {
  INITIAL_MIGRATION_SQL,
  migrateProviderConfigColumns,
  migrateSkillInvocationColumns
} from "./migrations";
import * as schema from "./schema";

export interface AppDatabase {
  sqlite: Database.Database;
  db: ReturnType<typeof drizzle<typeof schema>>;
}

export function createAppDatabase(databasePath: string): AppDatabase {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });

  const sqlite = new Database(databasePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.exec(INITIAL_MIGRATION_SQL);
  migrateProviderConfigColumns(sqlite);
  migrateSkillInvocationColumns(sqlite);

  return {
    sqlite,
    db: drizzle(sqlite, { schema })
  };
}
