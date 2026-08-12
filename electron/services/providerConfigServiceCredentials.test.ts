import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createProviderConfigTestContext,
  credentialInputKey,
  privateCredential,
  type ProviderConfigTestContext
} from "./providerConfigService.testUtils";

let context: ProviderConfigTestContext;
let database: ProviderConfigTestContext["database"];
let providerConfigService: ProviderConfigTestContext["providerConfigService"];
let credentialVault: ProviderConfigTestContext["credentialVault"];
let detectionService: ProviderConfigTestContext["detectionService"];
let connectionTester: ProviderConfigTestContext["connectionTester"];

beforeEach(() => {
  context = createProviderConfigTestContext();
  ({ database, providerConfigService, credentialVault, detectionService, connectionTester } = context);
});

afterEach(() => {
  context.cleanup();
});

describe("ProviderConfigService credentials and safety", () => {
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
