import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { providerConfigs } from "../db/schema";
import { INVALID_PROVIDER_PRESET_ERROR } from "./providerConfigReconciliation";
import { ProviderConfigService } from "./providerConfigService";

let tempDir: string;
let database: AppDatabase;
let providerConfigService: ProviderConfigService;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-preset-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  providerConfigService = new ProviderConfigService({ database });
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("ProviderConfigService preset reconciliation", () => {
  it("persists a mismatched provider preset as a non-default error", () => {
    database.db.insert(providerConfigs).values({
      id: "mismatched-provider",
      providerType: "Codex",
      displayName: "Codex",
      authStatus: "connected",
      modelId: null,
      reasoningLevel: null,
      providerPreset: "claude-code-cli",
      baseUrl: null,
      lastError: null,
      credentialConfigured: 0,
      isDefault: 1,
      createdAt: 1,
      updatedAt: 1
    }).run();

    const summary = providerConfigService.listProviders().find(
      (provider) => provider.id === "mismatched-provider"
    );
    const persisted = database.sqlite.prepare(`
      SELECT provider_preset, auth_status, last_error, is_default
      FROM provider_configs WHERE id = ?
    `).get("mismatched-provider");

    expect(summary).toMatchObject({
      preset: "codex-cli",
      authStatus: "error",
      lastError: INVALID_PROVIDER_PRESET_ERROR,
      isDefault: false
    });
    expect(persisted).toEqual({
      provider_preset: "codex-cli",
      auth_status: "error",
      last_error: INVALID_PROVIDER_PRESET_ERROR,
      is_default: 0
    });
    expect(providerConfigService.getDefaultProvider()).toBeNull();
  });
});
