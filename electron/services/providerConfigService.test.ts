import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { providerConfigs } from "../db/schema";
import { INVALID_PROVIDER_PRESET_ERROR } from "./providerConfigReconciliation";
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

  it("returns first-run provider choices before configuration", () => {
    const providers = providerConfigService.listProviders();

    expect(providers.map((provider) => provider.providerType)).toEqual([
      "Codex",
      "ClaudeCode",
      "ThirdPartyAPI"
    ]);
    expect(providers.every((provider) => !provider.isDefault)).toBe(true);
  });

  it.each(["custom-responses", "qwen-bailian"] as const)(
    "supplements both CLI providers and refreshes them independently when SQLite contains only %s",
    async (preset) => {
      await providerConfigService.configure({
        providerType: "ThirdPartyAPI",
        preset,
        modelId: "gpt-compatible",
        endpoint: "https://api.example.com/v1",
        [credentialInputKey()]: privateCredential()
      });
      detectionService.detectCodex.mockClear();
      detectionService.detectClaudeCode.mockClear();
      detectionService.detectCodex.mockResolvedValue({ status: "connected" });
      detectionService.detectClaudeCode.mockResolvedValue({ status: "unavailable" });

      expect(providerConfigService.listProviders()).toEqual(expect.arrayContaining([
        expect.objectContaining({ providerType: "ThirdPartyAPI", preset }),
        expect.objectContaining({ providerType: "Codex", preset: "codex-cli" }),
        expect.objectContaining({ providerType: "ClaudeCode", preset: "claude-code-cli" })
      ]));

      const refreshed = await providerConfigService.refreshStatuses();

      expect(detectionService.detectCodex).toHaveBeenCalledTimes(1);
      expect(detectionService.detectClaudeCode).toHaveBeenCalledTimes(1);
      expect(refreshed).toEqual(expect.arrayContaining([
        expect.objectContaining({ providerType: "ThirdPartyAPI", preset }),
        expect.objectContaining({ providerType: "Codex", authStatus: "connected" }),
        expect.objectContaining({ providerType: "ClaudeCode", authStatus: "unavailable" })
      ]));
    }
  );

  it("supplements only the missing CLI provider without duplicating saved CLI metadata", async () => {
    await providerConfigService.configure({ providerType: "Codex" });

    const providers = providerConfigService.listProviders();

    expect(providers.filter((provider) => (
      provider.providerType === "Codex" && provider.preset === "codex-cli"
    ))).toHaveLength(1);
    expect(providers.filter((provider) => (
      provider.providerType === "ClaudeCode" && provider.preset === "claude-code-cli"
    ))).toHaveLength(1);
  });

  it("continues refreshing Claude and third-party summaries when Codex detection rejects", async () => {
    await providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint: "https://api.example.com/v1",
      [credentialInputKey()]: privateCredential()
    });
    detectionService.detectCodex.mockClear();
    detectionService.detectClaudeCode.mockClear();
    detectionService.detectCodex.mockRejectedValue(new Error("detector failed"));
    detectionService.detectClaudeCode.mockResolvedValue({ status: "connected" });

    const refreshed = await providerConfigService.refreshStatuses();

    expect(detectionService.detectCodex).toHaveBeenCalledTimes(1);
    expect(detectionService.detectClaudeCode).toHaveBeenCalledTimes(1);
    expect(refreshed).toEqual(expect.arrayContaining([
      expect.objectContaining({ providerType: "ThirdPartyAPI", preset: "custom-responses" }),
      expect.objectContaining({ providerType: "Codex", authStatus: "error", lastError: "Provider detection failed" }),
      expect.objectContaining({ providerType: "ClaudeCode", authStatus: "connected" })
    ]));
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

  it.each([
    "https://private-user@api.example.com/v1",
    "https://api.example.com/v1?credential=private-query-value",
    "https://api.example.com/v1#private-fragment-value",
    "http://api.example.com/v1",
    "file:///private/provider-endpoint"
  ])("rejects unsafe endpoint %s before writing a credential or configuration", async (endpoint) => {
    const credential = privateCredential();

    await expect(providerConfigService.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint,
      [credentialInputKey()]: credential
    })).rejects.toThrow("Responses 请求配置无效");

    expect(credentialVault.has("provider-1")).toBe(false);
    expect(
      database.sqlite.prepare("SELECT COUNT(*) AS count FROM provider_configs").get()
    ).toEqual({ count: 0 });
    expect(JSON.stringify(providerConfigService.listProviders())).not.toContain("private-");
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
