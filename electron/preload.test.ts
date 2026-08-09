import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "../src/shared/ipc/channels";

const exposeInMainWorld = vi.fn();
const invoke = vi.fn();

vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke, on: vi.fn(), removeListener: vi.fn() }
}));

describe("provider preload API", () => {
  beforeEach(async () => {
    vi.resetModules();
    exposeInMainWorld.mockClear();
    invoke.mockReset();
    await import("./preload");
  });

  it("exposes only the new provider configuration operations", async () => {
    const api = exposeInMainWorld.mock.calls[0]?.[1] as {
      providers: Record<string, (input?: unknown) => Promise<unknown>>;
    };
    const input = { providerType: "Codex" };

    await api.providers.configure(input);
    await api.providers.testConnection("provider-1");
    await api.providers.clearCredential("provider-1");
    await api.providers.refreshStatuses();

    expect(invoke).toHaveBeenNthCalledWith(1, IPC_CHANNELS.PROVIDER_CONFIGURE, input);
    expect(invoke).toHaveBeenNthCalledWith(2, IPC_CHANNELS.PROVIDER_TEST, "provider-1");
    expect(invoke).toHaveBeenNthCalledWith(3, IPC_CHANNELS.PROVIDER_CLEAR_CREDENTIAL, "provider-1");
    expect(invoke).toHaveBeenNthCalledWith(4, IPC_CHANNELS.PROVIDER_REFRESH);
    expect(api.providers.saveDefault).toBeUndefined();
  });
});
