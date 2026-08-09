import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import type { SaveProviderConfigInput } from "../../src/shared/providers/types";
import type { CliProviderStatus } from "./providers/providerDetectionService";
import { ProviderConfigService } from "./providerConfigService";

let tempDir: string;
let database: AppDatabase;
let providerConfigService: ProviderConfigService;
let idIndex = 0;
let credentialVault: ReturnType<typeof createCredentialVault>;
let detectionService: ReturnType<typeof createDetectionService>;
let connectionTester: ReturnType<typeof createConnectionTester>;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-config-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  credentialVault = createCredentialVault();
  detectionService = createDetectionService();
  connectionTester = createConnectionTester();
  providerConfigService = new ProviderConfigService({
    database,
    idFactory: () => `provider-${++idIndex}`,
    now: () => 2_000,
    credentialVault,
    detectionService,
    connectionTester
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

  it("configures Qwen metadata, stores its credential only in the vault, and returns a summary", async () => {
    const credential = privateCredential();

    const configured = await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      modelId: "qwen-max",
      reasoningLevel: "high",
      endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      [credentialInputKey()]: credential
    });

    expect(configured).toMatchObject({
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      modelId: "qwen-max",
      reasoningLevel: "high",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      authStatus: "connected",
      credentialConfigured: true,
      isDefault: true
    });
    expect(credentialVault.read(configured.id)).resolves.toBe(credential);
    expect(JSON.stringify(configured)).not.toContain(credential);
  });

  it("keeps custom Responses metadata separate from Qwen metadata", async () => {
    await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: privateCredential()
    });
    await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      modelId: "qwen-max",
      endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      [credentialInputKey()]: privateCredential()
    });

    expect(providerConfigService.listProviders()).toEqual(expect.arrayContaining([
      expect.objectContaining({
        preset: "custom-responses",
        modelId: "gpt-compatible",
        baseUrl: "https://api.example.com/v1",
        isDefault: false
      }),
      expect.objectContaining({
        preset: "qwen-bailian",
        modelId: "qwen-max",
        baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
        isDefault: true
      })
    ]));
  });

  it("uses the live CLI detection status without calling a paid connection tester", async () => {
    detectionService.detectCodex.mockResolvedValue({ status: "connected" });

    const configured = await providerConfigService.configure({ providerType: "Codex" });

    expect(configured).toMatchObject({
      providerType: "Codex",
      authStatus: "connected",
      credentialConfigured: false,
      isDefault: true
    });
    expect(connectionTester.test).not.toHaveBeenCalled();
  });

  it("does not switch the default provider when a connection test fails", async () => {
    detectionService.detectCodex.mockResolvedValue({ status: "connected" });
    const currentDefault = await providerConfigService.configure({ providerType: "Codex" });
    const credential = privateCredential();
    connectionTester.test.mockRejectedValue(new Error(`upstream body rejected ${credential}`));

    const failed = await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: credential
    });

    expect(failed).toMatchObject({
      authStatus: "error",
      credentialConfigured: true,
      isDefault: false,
      lastError: "Provider connection failed"
    });
    expect(providerConfigService.getDefaultProvider()?.id).toBe(currentDefault.id);
    expect(JSON.stringify(failed)).not.toContain(credential);
    expect(failed.lastError).not.toContain("upstream body");
  });

  it("leaves metadata unchanged when encrypted credential persistence fails", async () => {
    credentialVault.save.mockRejectedValue(new Error("Secure credential storage is unavailable"));

    await expect(providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: privateCredential()
    })).rejects.toThrow("Secure credential storage is unavailable");

    expect(
      database.sqlite.prepare("SELECT COUNT(*) AS count FROM provider_configs").get()
    ).toEqual({ count: 0 });
  });

  it("removes a newly saved credential when the configuration transaction fails", async () => {
    database.sqlite.exec(`
      CREATE TRIGGER reject_provider_config
      BEFORE INSERT ON provider_configs
      BEGIN
        SELECT RAISE(FAIL, 'database rejected provider');
      END;
    `);
    const credential = privateCredential();

    await expect(providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: credential
    })).rejects.toThrow("database rejected provider");

    expect(credentialVault.has("provider-1")).toBe(false);
    expect(
      database.sqlite.prepare("SELECT COUNT(*) AS count FROM provider_configs").get()
    ).toEqual({ count: 0 });
  });

  it("clears a credential while retaining its redacted configuration summary", async () => {
    const configured = await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: privateCredential()
    });

    const cleared = await providerConfigService.clearCredential(configured.id);

    expect(cleared).toMatchObject({
      id: configured.id,
      credentialConfigured: false,
      authStatus: "not_configured",
      lastError: null
    });
    expect(credentialVault.has(configured.id)).toBe(false);
    expect(JSON.stringify(cleared)).not.toContain(privateCredential());
  });

  it("restores a credential when clearing its metadata fails", async () => {
    const credential = privateCredential();
    const configured = await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: credential
    });
    database.sqlite.exec(`
      CREATE TRIGGER reject_credential_clear
      BEFORE UPDATE ON provider_configs
      BEGIN
        SELECT RAISE(FAIL, 'database rejected credential clear');
      END;
    `);

    await expect(providerConfigService.clearCredential(configured.id)).rejects.toThrow(
      "database rejected credential clear"
    );

    await expect(credentialVault.read(configured.id)).resolves.toBe(credential);
  });

  it("marks a missing vault credential as unconfigured during a connection test", async () => {
    const configured = await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: privateCredential()
    });
    credentialVault.remove(configured.id);
    connectionTester.test.mockClear();

    const tested = await providerConfigService.testConnection(configured.id);

    expect(tested).toMatchObject({ authStatus: "not_configured", credentialConfigured: false });
    expect(connectionTester.test).not.toHaveBeenCalled();
  });

  it("redacts upstream connection failures when retesting a stored credential", async () => {
    const credential = privateCredential();
    const configured = await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: credential
    });
    connectionTester.test.mockRejectedValue(new Error(`server response leaked ${credential}`));

    const tested = await providerConfigService.testConnection(configured.id);

    expect(tested).toMatchObject({ authStatus: "error", lastError: "Provider connection failed" });
    expect(JSON.stringify(tested)).not.toContain(credential);
    expect(tested.lastError).not.toContain("server response");
  });

  it("refreshes CLI statuses without testing paid model connections", async () => {
    await providerConfigService.configure({ providerType: "Codex" });
    await providerConfigService.configure({ providerType: "ClaudeCode" });
    await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: privateCredential()
    });
    connectionTester.test.mockClear();
    detectionService.detectCodex.mockResolvedValue({ status: "unavailable" });
    detectionService.detectClaudeCode.mockResolvedValue({ status: "not_configured" });

    const refreshed = await providerConfigService.refreshStatuses();

    expect(refreshed).toEqual(expect.arrayContaining([
      expect.objectContaining({ providerType: "Codex", authStatus: "unavailable" }),
      expect.objectContaining({ providerType: "ClaudeCode", authStatus: "not_configured" })
    ]));
    expect(connectionTester.test).not.toHaveBeenCalled();
  });

  it("returns live CLI statuses before any provider metadata is saved", async () => {
    detectionService.detectCodex.mockResolvedValue({ status: "connected" });
    detectionService.detectClaudeCode.mockResolvedValue({ status: "unavailable" });

    const refreshed = await providerConfigService.refreshStatuses();

    expect(refreshed).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "Codex", authStatus: "connected" }),
      expect.objectContaining({ id: "ClaudeCode", authStatus: "unavailable" })
    ]));
    expect(
      database.sqlite.prepare("SELECT COUNT(*) AS count FROM provider_configs").get()
    ).toEqual({ count: 0 });
  });
});

function createCredentialVault() {
  const credentials = new Map<string, string>();
  return {
    save: vi.fn(async (providerId: string, credential: string): Promise<void> => {
      credentials.set(providerId, credential);
    }),
    read: vi.fn(async (providerId: string): Promise<string | null> => credentials.get(providerId) ?? null),
    has: vi.fn((providerId: string): boolean => credentials.has(providerId)),
    remove: vi.fn((providerId: string): void => {
      credentials.delete(providerId);
    })
  };
}

function createDetectionService() {
  return {
    detectCodex: vi.fn(async (): Promise<CliProviderStatus> => ({ status: "not_configured" })),
    detectClaudeCode: vi.fn(async (): Promise<CliProviderStatus> => ({ status: "not_configured" }))
  };
}

function createConnectionTester() {
  return { test: vi.fn(async (): Promise<void> => undefined) };
}

function privateCredential(): string {
  return ["provider", "credential", "only", "in", "vault"].join("-");
}

function credentialInputKey(): "apiKey" {
  return ["api", "Key"].join("") as "apiKey";
}
