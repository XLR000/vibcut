import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase } from "./client";
import { ProviderConfigService } from "../services/providerConfigService";

let tempDir: string;
let databasePath: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-migration-"));
  databasePath = path.join(tempDir, "legacy.sqlite");

  const legacyDatabase = new Database(databasePath);
  legacyDatabase.exec(`
    CREATE TABLE provider_configs (
      id TEXT PRIMARY KEY NOT NULL,
      provider_type TEXT NOT NULL,
      display_name TEXT NOT NULL,
      auth_status TEXT NOT NULL,
      model_id TEXT,
      reasoning_level TEXT,
      is_default INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    INSERT INTO provider_configs VALUES (
      'legacy-provider', 'ThirdPartyAPI', 'Legacy API', 'connected',
      'gpt-4.1', NULL, 1, 100, 100
    );
  `);
  legacyDatabase.close();
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("provider metadata migration", () => {
  it("adds provider runtime metadata to legacy rows without losing them on repeat", () => {
    const firstOpen = createAppDatabase(databasePath);
    firstOpen.sqlite.close();

    const database = createAppDatabase(databasePath);
    const columns = database.sqlite
      .prepare("PRAGMA table_info(provider_configs)")
      .all() as Array<{ name: string }>;
    const legacyProvider = database.sqlite
      .prepare("SELECT id, credential_configured FROM provider_configs WHERE id = ?")
      .get("legacy-provider") as { id: string; credential_configured: number };

    expect(columns.map((column) => column.name)).toEqual(expect.arrayContaining([
      "provider_preset",
      "base_url",
      "last_error",
      "credential_configured"
    ]));
    expect(legacyProvider).toEqual({ id: "legacy-provider", credential_configured: 0 });
    expect(new ProviderConfigService({ database }).listProviders()).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "legacy-provider",
        preset: "custom-responses",
        baseUrl: null,
        lastError: "Provider endpoint invalid",
        credentialConfigured: false,
        authStatus: "error",
        isDefault: false
      })
    ]));

    database.sqlite.close();
  });

});
