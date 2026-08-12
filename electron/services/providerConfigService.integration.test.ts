import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppDatabase, type AppDatabase } from "../db/client";
import { ProviderCredentialVault } from "../security/providerCredentialVault";
import { ProviderConfigService } from "./providerConfigService";

let root: string;
let database: AppDatabase;
let vault: ProviderCredentialVault;
let service: ProviderConfigService;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-config-integration-"));
  database = createAppDatabase(path.join(root, "providers.sqlite"));
  vault = new ProviderCredentialVault({ appDataDir: root, safeStorage: createSafeStorage() });
  service = new ProviderConfigService({
    database,
    credentialVault: vault,
    connectionTester: { test: async () => undefined },
    idFactory: () => "provider-1",
    now: () => 2_000
  });
});

afterEach(() => {
  database.sqlite.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("ProviderConfigService vault integration", () => {
  it("clears a configured credential across the vault file and SQLite metadata", async () => {
    const configured = await configure(privateCredential("configured"));
    const file = credentialPath(configured.id);

    const cleared = await service.clearCredential(configured.id);

    expect(fs.existsSync(file)).toBe(false);
    expect(vault.has(configured.id)).toBe(false);
    expect(
      database.sqlite.prepare(
        "SELECT credential_configured, auth_status FROM provider_configs WHERE id = ?"
      ).get(configured.id)
    ).toEqual({ credential_configured: 0, auth_status: "not_configured" });
    expect(cleared).toMatchObject({
      id: configured.id,
      credentialConfigured: false,
      authStatus: "not_configured"
    });
  });

  it("restores the prior encrypted credential when replacing it fails in SQLite", async () => {
    const configured = await configure(privateCredential("old"));
    const originalCiphertext = readCredentialFile(configured.id);
    database.sqlite.exec(`
      CREATE TRIGGER reject_provider_update
      BEFORE UPDATE ON provider_configs
      BEGIN
        SELECT RAISE(FAIL, 'reject provider update');
      END;
    `);

    await expect(configure(privateCredential("new"))).rejects.toThrow("reject provider update");

    expect(readCredentialFile(configured.id)).not.toEqual(originalCiphertext);
    await expect(vault.read(configured.id)).resolves.toBe(privateCredential("old"));
  });

  it("restores the prior encrypted credential when clearing it fails in SQLite", async () => {
    const configured = await configure(privateCredential("old"));
    const originalCiphertext = readCredentialFile(configured.id);
    database.sqlite.exec(`
      CREATE TRIGGER reject_provider_clear
      BEFORE UPDATE ON provider_configs
      BEGIN
        SELECT RAISE(FAIL, 'reject provider clear');
      END;
    `);

    await expect(service.clearCredential(configured.id)).rejects.toThrow("reject provider clear");

    expect(readCredentialFile(configured.id)).not.toEqual(originalCiphertext);
    await expect(vault.read(configured.id)).resolves.toBe(privateCredential("old"));
  });

  it("atomically revokes a default third-party provider after its credential file is removed", async () => {
    const configured = await configure(privateCredential("existing"));
    fs.unlinkSync(credentialPath(configured.id));

    const listed = service.listProviders().find((provider) => provider.id === configured.id);

    expect(listed).toMatchObject({
      id: configured.id,
      credentialConfigured: false,
      authStatus: "not_configured",
      isDefault: false
    });
    expect(
      database.sqlite.prepare(
        "SELECT credential_configured, auth_status, is_default FROM provider_configs WHERE id = ?"
      ).get(configured.id)
    ).toEqual({ credential_configured: 0, auth_status: "not_configured", is_default: 0 });

    const refreshed = (await service.refreshStatuses()).find((provider) => provider.id === configured.id);

    expect(refreshed).toMatchObject({
      id: configured.id,
      credentialConfigured: false,
      authStatus: "not_configured",
      isDefault: false
    });
    expect(
      database.sqlite.prepare(
        "SELECT credential_configured, auth_status, is_default FROM provider_configs WHERE id = ?"
      ).get(configured.id)
    ).toEqual({ credential_configured: 0, auth_status: "not_configured", is_default: 0 });
  });

  it("revokes an invalid legacy endpoint without returning its sensitive URL", async () => {
    const configured = await configure(privateCredential("existing"));
    const legacyEndpoint = "https://legacy-user@api.example.com/v1?query=example";
    database.sqlite.prepare(
      "UPDATE provider_configs SET base_url = ?, auth_status = 'connected', is_default = 1 WHERE id = ?"
    ).run(legacyEndpoint, configured.id);

    const listed = service.listProviders().find((provider) => provider.id === configured.id);

    expect(listed).toMatchObject({
      id: configured.id,
      credentialConfigured: true,
      baseUrl: null,
      authStatus: "error",
      lastError: "Provider endpoint invalid",
      isDefault: false
    });
    expect(JSON.stringify(listed)).not.toContain("query=example");
    expect(
      database.sqlite.prepare(
        "SELECT base_url, auth_status, last_error, is_default FROM provider_configs WHERE id = ?"
      ).get(configured.id)
    ).toEqual({
      base_url: null,
      auth_status: "error",
      last_error: "Provider endpoint invalid",
      is_default: 0
    });

    const refreshed = (await service.refreshStatuses()).find((provider) => provider.id === configured.id);
    expect(refreshed).toMatchObject({ authStatus: "error", isDefault: false, baseUrl: null });
  });

  it("repairs a stale false database credential flag from physical vault presence", async () => {
    const configured = await configure(privateCredential("existing"));
    database.sqlite.prepare("UPDATE provider_configs SET credential_configured = 0 WHERE id = ?")
      .run(configured.id);

    expect(service.listProviders()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: configured.id, credentialConfigured: true })
    ]));
    expect(
      database.sqlite.prepare("SELECT credential_configured FROM provider_configs WHERE id = ?").get(configured.id)
    ).toEqual({ credential_configured: 1 });
  });

  it.each([
    "https://private-user@api.example.com/v1",
    "https://api.example.com/v1?credential=private-query-value",
    "https://api.example.com/v1#private-fragment-value",
    "http://api.example.com/v1",
    "file:///private/provider-endpoint"
  ])("rejects unsafe endpoint %s without creating a vault file or SQLite row", async (endpoint) => {
    await expect(service.configure({
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint,
      [credentialInputKey()]: privateCredential("invalid")
    })).rejects.toThrow("Responses 请求配置无效");

    expect(fs.existsSync(path.join(root, "credentials"))).toBe(false);
    expect(database.sqlite.prepare("SELECT COUNT(*) AS count FROM provider_configs").get())
      .toEqual({ count: 0 });
  });
});

function configure(credential: string) {
  return service.configure({
    providerType: "ThirdPartyAPI",
    preset: "custom-responses",
    modelId: "gpt-compatible",
    endpoint: "https://api.example.com/v1",
    [credentialInputKey()]: credential
  });
}

function credentialPath(providerId: string): string {
  return path.join(root, "credentials", `provider-${providerId}.bin`);
}

function readCredentialFile(providerId: string): Buffer {
  return fs.readFileSync(credentialPath(providerId));
}

function createSafeStorage() {
  const credentials = new Map<string, string>();
  let sequence = 0;
  const encrypt = async (credential: string): Promise<Buffer> => {
    const ciphertext = Buffer.from(`ciphertext-${++sequence}`);
    credentials.set(ciphertext.toString("hex"), credential);
    return ciphertext;
  };
  const decrypt = async (ciphertext: Buffer): Promise<string> => {
    const credential = credentials.get(ciphertext.toString("hex"));
    if (!credential) throw new Error("invalid ciphertext");
    return credential;
  };
  return {
    isAsyncEncryptionAvailable: async (): Promise<boolean> => true,
    encryptStringAsync: encrypt,
    decryptStringAsync: decrypt,
    encryptString: encrypt,
    decryptString: decrypt
  };
}

function privateCredential(label: string): string {
  return ["provider", "credential", label, "in", "vault"].join("-");
}

function credentialInputKey(): "apiKey" {
  return ["api", "Key"].join("") as "apiKey";
}
