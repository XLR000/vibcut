import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createProviderConfigTestContext,
  credentialInputKey,
  privateCredential,
  type ProviderConfigTestContext
} from "./providerConfigService.testUtils";

let context: ProviderConfigTestContext;
let providerConfigService: ProviderConfigTestContext["providerConfigService"];
let credentialVault: ProviderConfigTestContext["credentialVault"];
let detectionService: ProviderConfigTestContext["detectionService"];
let connectionTester: ProviderConfigTestContext["connectionTester"];

beforeEach(() => {
  context = createProviderConfigTestContext();
  ({ providerConfigService, credentialVault, detectionService, connectionTester } = context);
});

afterEach(() => {
  context.cleanup();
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
});
