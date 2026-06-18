import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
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
});
