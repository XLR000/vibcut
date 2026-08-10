import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VibCutApi } from "../../shared/ipc/types";
import { useProviderStore } from "./providerStore";

const RAW_PROVIDER_ERROR =
  "SYNTHETIC_SECRET_SENTINEL https://private.example/v1 Authorization: Bearer synthetic";

const providerApi = {
  list: vi.fn(),
  configure: vi.fn(),
  testConnection: vi.fn(),
  clearCredential: vi.fn(),
  refreshStatuses: vi.fn()
};

beforeEach(() => {
  vi.resetAllMocks();
  useProviderStore.setState({
    providers: [],
    status: "idle",
    activeProviderId: null,
    errorMessage: null
  });
  window.vibcut = { providers: providerApi } as unknown as VibCutApi;
});

describe("providerStore error redaction", () => {
  it("uses fixed copy when loading providers fails", async () => {
    providerApi.list.mockRejectedValue(new Error(RAW_PROVIDER_ERROR));

    await useProviderStore.getState().loadProviders();

    expectSanitizedError("Provider 列表加载失败，请重试");
  });

  it("uses fixed copy when refreshing provider status fails", async () => {
    providerApi.refreshStatuses.mockRejectedValue(new Error(RAW_PROVIDER_ERROR));

    await useProviderStore.getState().refreshProviders();

    expectSanitizedError("Provider 状态检测失败，请重试");
  });

  it("uses fixed copy for a default-provider configuration failure", async () => {
    providerApi.configure.mockRejectedValue({ detail: RAW_PROVIDER_ERROR });

    await useProviderStore.getState().configureProvider({
      providerType: "Codex",
      preset: "codex-cli"
    });

    expectSanitizedError("Provider 配置失败，请检查设置后重试");
  });

  it("uses fixed copy when testing a provider fails", async () => {
    providerApi.testConnection.mockRejectedValue(new Error(RAW_PROVIDER_ERROR));

    await useProviderStore.getState().testProvider("provider-1");

    expectSanitizedError("Provider 连接测试失败，请重试");
  });

  it("uses fixed copy when clearing a credential fails", async () => {
    providerApi.clearCredential.mockRejectedValue(new Error(RAW_PROVIDER_ERROR));

    await useProviderStore.getState().clearCredential("provider-1");

    expectSanitizedError("凭证清除失败，请重试");
  });
});

function expectSanitizedError(expectedMessage: string) {
  const { errorMessage, status } = useProviderStore.getState();
  expect(status).toBe("error");
  expect(errorMessage).toBe(expectedMessage);
  expect(errorMessage).not.toContain("SYNTHETIC_SECRET_SENTINEL");
  expect(errorMessage).not.toContain("https://private.example/v1");
  expect(errorMessage).not.toContain("Authorization");
}
