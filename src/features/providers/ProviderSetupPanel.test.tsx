import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderConfigSummary } from "../../shared/providers/types";
import { ProviderSetupPanel } from "./ProviderSetupPanel";
import { ProviderStatusCard } from "./ProviderStatusCard";
import { useProviderStore } from "./providerStore";

beforeEach(() => {
  useProviderStore.setState({ providers: [], status: "idle", errorMessage: null });
});

describe("Provider setup", () => {
  it("keeps auth status truthful while saving the default", async () => {
    const provider = createProvider(false);
    const savedProvider = createProvider(true);
    let resolveSave: (value: ProviderConfigSummary) => void = () => undefined;
    window.vibcut = {
      getAppStatus: vi.fn(),
      projects: {
        create: vi.fn(),
        open: vi.fn(),
        listRecent: vi.fn(),
        removeRecent: vi.fn(),
        delete: vi.fn(),
        updateSettings: vi.fn()
      },
      media: {
        selectImportFiles: vi.fn(),
        importFiles: vi.fn(),
        listProjectAssets: vi.fn(),
        removeAsset: vi.fn()
      },
      mediaTasks: {
        start: vi.fn(),
        cancel: vi.fn(),
        list: vi.fn(),
        onUpdated: vi.fn().mockReturnValue(() => undefined)
      },
      transcripts: {
        get: vi.fn(),
        createFromSubtitle: vi.fn(),
        updateSegment: vi.fn(),
        start: vi.fn(),
        cancel: vi.fn(),
        listTasks: vi.fn(),
        onTaskUpdated: vi.fn().mockReturnValue(() => undefined)
      },
      providers: {
        list: vi.fn()
          .mockResolvedValueOnce([provider])
          .mockResolvedValue([savedProvider]),
        configure: vi.fn(
          () =>
            new Promise<ProviderConfigSummary>((resolve) => {
              resolveSave = resolve;
            })
        ),
        testConnection: vi.fn(),
        clearCredential: vi.fn(),
        refreshStatuses: vi.fn()
      }
    };

    render(
      <>
        <ProviderSetupPanel />
        <ProviderStatusCard />
      </>
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Codex 未配置" })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole("button", { name: "Codex 未配置" }));

    await waitFor(() => expect(screen.getByText("保存中")).toBeInTheDocument());
    expect(screen.getByLabelText("Provider 状态")).toHaveTextContent("Agent Runtime 未连接");
    expect(screen.getByLabelText("Provider 状态")).not.toHaveTextContent("连接中");

    act(() => resolveSave(savedProvider));
    await waitFor(() => expect(screen.queryByText("保存中")).not.toBeInTheDocument());
    expect(screen.getByLabelText("Provider 状态")).toHaveTextContent("Codex 未配置");
  });
});

function createProvider(isDefault: boolean): ProviderConfigSummary {
  return {
    id: "Codex",
    providerType: "Codex",
    displayName: "Codex",
    authStatus: "not_configured",
    modelId: null,
    reasoningLevel: null,
    preset: "codex-cli",
    baseUrl: null,
    lastError: null,
    credentialConfigured: false,
    isDefault,
    createdAt: 0,
    updatedAt: Number(isDefault)
  };
}
