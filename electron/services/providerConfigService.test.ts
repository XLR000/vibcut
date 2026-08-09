import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import type { SaveProviderConfigInput } from "../../src/shared/providers/types";
import { ProviderConfigService } from "./providerConfigService";

let tempDir: string;
let database: AppDatabase;
let providerConfigService: ProviderConfigService;
let idIndex = 0;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-config-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  providerConfigService = new ProviderConfigService({
    database,
    idFactory: () => `provider-${++idIndex}`,
    now: () => 2_000
  });
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
  idIndex = 0;
});

describe("ProviderConfigService", () => {
  it("returns first-run provider choices before configuration", () => {
    const providers = providerConfigService.listProviders();

    expect(providers.map((provider) => provider.providerType)).toEqual([
      "Codex",
      "ClaudeCode",
      "ThirdPartyAPI"
    ]);
    expect(providers.every((provider) => !provider.isDefault)).toBe(true);
  });

  it("saves and replaces the default provider without storing credentials", () => {
    providerConfigService.saveDefaultProvider({ providerType: "Codex" });
    providerConfigService.saveDefaultProvider({ providerType: "ThirdPartyAPI", modelId: "gpt-4.1" });

    const providers = providerConfigService.listProviders();
    const defaultProvider = providers.find((provider) => provider.isDefault);

    expect(defaultProvider?.providerType).toBe("ThirdPartyAPI");
    expect(defaultProvider?.modelId).toBe("gpt-4.1");
    expect(defaultProvider?.authStatus).toBe("not_configured");
    expect(JSON.stringify(providers)).not.toContain("sk-");
  });

  it("keeps Qwen and custom Responses configurations separate by preset", () => {
    providerConfigService.saveDefaultProvider({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-4.1"
    });
    providerConfigService.saveDefaultProvider({
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      modelId: "qwen-max"
    });

    const providers = providerConfigService.listProviders();
    const customResponses = providers.find((provider) => provider.preset === "custom-responses");
    const qwen = providers.find((provider) => provider.preset === "qwen-bailian");

    expect(providers).toHaveLength(2);
    expect(customResponses).toMatchObject({
      providerType: "ThirdPartyAPI",
      modelId: "gpt-4.1",
      isDefault: false
    });
    expect(qwen).toMatchObject({
      providerType: "ThirdPartyAPI",
      modelId: "qwen-max",
      isDefault: true
    });
  });

  it("rejects presets that do not belong to the provider type without writing a row", () => {
    const invalidInput = {
      providerType: "Codex",
      preset: "qwen-bailian"
    } as unknown as SaveProviderConfigInput;

    expect(() => providerConfigService.saveDefaultProvider(invalidInput)).toThrow(
      'Preset "qwen-bailian" is not valid for provider type "Codex"'
    );
    expect(
      database.sqlite.prepare("SELECT COUNT(*) AS count FROM provider_configs").get()
    ).toEqual({ count: 0 });
  });

  it("does not reuse a preset row that belongs to another provider type", () => {
    database.sqlite.exec(`
      INSERT INTO provider_configs (
        id, provider_type, display_name, auth_status, provider_preset,
        is_default, created_at, updated_at
      ) VALUES (
        'invalid-codex-qwen', 'Codex', 'Invalid Codex', 'connected', 'qwen-bailian',
        1, 1, 1
      )
    `);

    providerConfigService.saveDefaultProvider({
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      modelId: "qwen-max"
    });

    const providers = providerConfigService.listProviders();

    expect(providers).toHaveLength(2);
    expect(providers.find((provider) => provider.id === "invalid-codex-qwen")).toMatchObject({
      providerType: "Codex",
      modelId: null,
      isDefault: false
    });
    expect(providers.find((provider) => provider.id === "provider-1")).toMatchObject({
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      modelId: "qwen-max",
      isDefault: true
    });
  });
});
