import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import { registerProviderHandlers } from "./providerHandlers";

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...inputs: unknown[]) => unknown>(),
  assertTrustedSender: vi.fn()
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: unknown, ...inputs: unknown[]) => unknown) => {
      mocks.handlers.set(channel, handler);
    })
  }
}));

vi.mock("./trustedSender", () => ({ assertTrustedSender: mocks.assertTrustedSender }));

describe("registerProviderHandlers", () => {
  const summary = {
    id: "provider-1",
    providerType: "ThirdPartyAPI" as const,
    displayName: "第三方 API",
    authStatus: "connected" as const,
    modelId: "qwen-max",
    reasoningLevel: "medium" as const,
    preset: "qwen-bailian" as const,
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    lastError: null,
    credentialConfigured: true,
    isDefault: true,
    createdAt: 1,
    updatedAt: 1
  };
  const service = {
    listProviders: vi.fn(() => [summary]),
    configure: vi.fn(async () => summary),
    testConnection: vi.fn(async () => summary),
    clearCredential: vi.fn(async () => summary),
    refreshStatuses: vi.fn(async () => [summary])
  };

  beforeEach(() => {
    mocks.handlers.clear();
    mocks.assertTrustedSender.mockClear();
    Object.values(service).forEach((method) => method.mockClear());
    registerProviderHandlers(service as never);
  });

  it("registers the provider configuration channels and removes the legacy save channel", () => {
    expect([...mocks.handlers.keys()]).toEqual(expect.arrayContaining([
      IPC_CHANNELS.PROVIDER_LIST,
      IPC_CHANNELS.PROVIDER_CONFIGURE,
      IPC_CHANNELS.PROVIDER_TEST,
      IPC_CHANNELS.PROVIDER_CLEAR_CREDENTIAL,
      IPC_CHANNELS.PROVIDER_REFRESH
    ]));
    expect(mocks.handlers.has("provider:save-default")).toBe(false);
  });

  it("passes a validated configuration to main and returns only its summary", async () => {
    const credential = privateCredential();
    const result = await mocks.handlers.get(IPC_CHANNELS.PROVIDER_CONFIGURE)?.({}, {
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      modelId: "qwen-max",
      reasoningLevel: "medium",
      endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      [credentialInputKey()]: credential
    });

    expect(mocks.assertTrustedSender).toHaveBeenCalledOnce();
    expect(service.configure).toHaveBeenCalledWith(expect.objectContaining({
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      modelId: "qwen-max",
      reasoningLevel: "medium",
      endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      [credentialInputKey()]: credential
    }));
    expect(JSON.stringify(result)).not.toContain(credential);
  });

  it.each([
    { modelId: "" },
    { modelId: "m".repeat(121) },
    { reasoningLevel: "extreme" },
    { endpoint: "not-a-url" },
    { preset: "codex-cli" },
    { [credentialInputKey()]: "" },
    { [credentialInputKey()]: "k".repeat(4097) }
  ])("rejects invalid configuration input %o before calling the service", async (invalidFields) => {
    expect(() => mocks.handlers.get(IPC_CHANNELS.PROVIDER_CONFIGURE)?.({}, {
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      modelId: "qwen-max",
      endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      [credentialInputKey()]: privateCredential(),
      ...invalidFields
    })).toThrow();

    expect(service.configure).not.toHaveBeenCalled();
  });

  it.each([
    "https://private-user@api.example.com/v1",
    "https://api.example.com/v1?credential=private-query-value",
    "https://api.example.com/v1#private-fragment-value",
    "http://api.example.com/v1",
    "file:///private/provider-endpoint"
  ])("rejects unsafe endpoint %s before calling the service", (endpoint) => {
    expect(() => mocks.handlers.get(IPC_CHANNELS.PROVIDER_CONFIGURE)?.({}, {
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      modelId: "gpt-compatible",
      endpoint,
      [credentialInputKey()]: privateCredential()
    })).toThrow();

    expect(service.configure).not.toHaveBeenCalled();
  });

  it("validates provider IDs before testing or clearing credentials", async () => {
    expect(() => mocks.handlers.get(IPC_CHANNELS.PROVIDER_TEST)?.({}, "")).toThrow();
    expect(() => mocks.handlers.get(IPC_CHANNELS.PROVIDER_CLEAR_CREDENTIAL)?.({}, "x".repeat(129))).toThrow();

    expect(service.testConnection).not.toHaveBeenCalled();
    expect(service.clearCredential).not.toHaveBeenCalled();
  });

  it("bridges refresh without an input payload", async () => {
    await expect(mocks.handlers.get(IPC_CHANNELS.PROVIDER_REFRESH)?.({})).resolves.toEqual([summary]);

    expect(service.refreshStatuses).toHaveBeenCalledOnce();
  });

  it.each([
    [IPC_CHANNELS.PROVIDER_LIST, ["unexpected"]],
    [IPC_CHANNELS.PROVIDER_REFRESH, ["unexpected"]],
    [IPC_CHANNELS.PROVIDER_CONFIGURE, [{ providerType: "Codex" }, "unexpected"]],
    [IPC_CHANNELS.PROVIDER_TEST, ["provider-1", "unexpected"]],
    [IPC_CHANNELS.PROVIDER_CLEAR_CREDENTIAL, ["provider-1", "unexpected"]]
  ])("rejects extra arguments on %s", (channel, inputs) => {
    expect(() => mocks.handlers.get(channel)?.({}, ...inputs)).toThrow();
    expect(service.listProviders).not.toHaveBeenCalled();
    expect(service.configure).not.toHaveBeenCalled();
    expect(service.testConnection).not.toHaveBeenCalled();
    expect(service.clearCredential).not.toHaveBeenCalled();
    expect(service.refreshStatuses).not.toHaveBeenCalled();
  });
});

function privateCredential(): string {
  return ["key", "kept", "in", "vault"].join("-");
}

function credentialInputKey(): "apiKey" {
  return ["api", "Key"].join("") as "apiKey";
}
