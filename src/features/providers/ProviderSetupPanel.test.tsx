import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VibCutApi } from "../../shared/ipc/types";
import type { ProviderConfigSummary } from "../../shared/providers/types";
import { useProjectStore } from "../projects/projectStore";
import { ProviderSetupPanel } from "./ProviderSetupPanel";
import { ProviderStatusCard } from "./ProviderStatusCard";
import { useProviderStore } from "./providerStore";

const RAW_PROVIDER_ERROR =
  "SYNTHETIC_SECRET_SENTINEL https://private.example/v1 Authorization: Bearer synthetic";
const CONFIGURE_ERROR = "Provider 配置失败，请检查设置后重试";

beforeEach(() => {
  useProviderStore.setState({ providers: [], status: "idle", errorMessage: null });
  useProjectStore.setState({ currentProject: null, status: "idle", errorMessage: null });
  const list = vi.fn().mockResolvedValue([
    createProvider({ providerType: "Codex", preset: "codex-cli" }),
    createProvider({
      providerType: "ClaudeCode",
      preset: "claude-code-cli",
      authStatus: "unavailable"
    })
  ]);
  window.vibcut = {
    providers: {
      list,
      configure: vi.fn(),
      testConnection: vi.fn(),
      clearCredential: vi.fn(),
      refreshStatuses: vi.fn(() => window.vibcut!.providers.list())
    }
  } as unknown as VibCutApi;
});

describe("Provider setup", () => {
  it("detects truthful CLI statuses when the panel first opens", async () => {
    window.vibcut!.providers.list = vi.fn().mockResolvedValue([
      createProvider({ providerType: "Codex", preset: "codex-cli" }),
      createProvider({ providerType: "ClaudeCode", preset: "claude-code-cli" })
    ]);
    window.vibcut!.providers.refreshStatuses = vi.fn().mockResolvedValue([
      createProvider({
        providerType: "Codex",
        preset: "codex-cli",
        authStatus: "connected"
      }),
      createProvider({
        providerType: "ClaudeCode",
        preset: "claude-code-cli",
        authStatus: "unavailable"
      })
    ]);

    render(<ProviderSetupPanel />);

    await waitFor(() => expect(window.vibcut?.providers.refreshStatuses).toHaveBeenCalledOnce());
    expect(screen.getByRole("heading", { name: "Codex" }).closest("article")).toHaveTextContent(
      "本机 CLI 已连接"
    );
    expect(screen.getByRole("heading", { name: "Claude Code" }).closest("article")).toHaveTextContent(
      "未安装，无法使用"
    );
  });

  it("shows all providers, truthful CLI availability, and privacy defaults", async () => {
    render(<ProviderSetupPanel />);

    await waitFor(() => expect(screen.getByRole("heading", { name: "Codex" })).toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "Claude Code" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "通义千问" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "自定义 Responses" })).toBeInTheDocument();
    expect(screen.getByText("未安装，无法使用")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "允许当前项目使用云 AI" })).toBeDisabled();
    expect(screen.getByText(
      "将发送字幕文本、时间戳、剪辑目标和 Skill 规则；不会发送视频或音频"
    )).toBeInTheDocument();
  });

  it("validates endpoint, model, and API Key before configuring Responses", async () => {
    render(<ProviderSetupPanel />);
    const qwen = await screen.findByRole("group", { name: "通义千问配置" });

    fireEvent.click(within(qwen).getByRole("button", { name: "保存并测试" }));
    expect(within(qwen).getByText("请输入 Endpoint")).toBeInTheDocument();
    expect(within(qwen).getByText("请输入模型 ID")).toBeInTheDocument();
    expect(within(qwen).getByText("请输入 API Key")).toBeInTheDocument();

    fireEvent.change(within(qwen).getByLabelText("Endpoint"), {
      target: { value: "http://api.example.com/v1" }
    });
    fireEvent.change(within(qwen).getByLabelText("模型 ID"), { target: { value: "qwen-max" } });
    fireEvent.change(within(qwen).getByLabelText("API Key"), { target: { value: "secret-key" } });
    fireEvent.click(within(qwen).getByRole("button", { name: "保存并测试" }));

    expect(within(qwen).getByText("仅支持 HTTPS 或本机 HTTP Endpoint")).toBeInTheDocument();
    expect(window.vibcut?.providers.configure).not.toHaveBeenCalled();
  });

  it("clears the API Key field after saving and never renders the credential", async () => {
    const saved = createProvider({
      id: "qwen-1",
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      authStatus: "connected",
      modelId: "qwen-max",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      credentialConfigured: true,
      isDefault: true
    });
    window.vibcut!.providers.configure = vi.fn().mockResolvedValue(saved);
    window.vibcut!.providers.list = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValue([saved]);
    render(<ProviderSetupPanel />);
    const qwen = await screen.findByRole("group", { name: "通义千问配置" });
    const credential = within(qwen).getByLabelText("API Key");

    fireEvent.change(within(qwen).getByLabelText("Endpoint"), {
      target: { value: "https://dashscope.aliyuncs.com/compatible-mode/v1" }
    });
    fireEvent.change(within(qwen).getByLabelText("模型 ID"), { target: { value: "qwen-max" } });
    fireEvent.change(credential, { target: { value: "secret-key" } });
    fireEvent.click(within(qwen).getByRole("button", { name: "保存并测试" }));

    await waitFor(() => expect(credential).toHaveValue(""));
    expect(credential).toHaveAttribute("placeholder", "已安全保存");
    expect(screen.queryByDisplayValue("secret-key")).not.toBeInTheDocument();
    expect(screen.queryByText("secret-key")).not.toBeInTheDocument();
  });

  it("clears the API Key and redacts a list refresh error after saving", async () => {
    const saved = createProvider({
      id: "qwen-1",
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      authStatus: "connected",
      modelId: "qwen-max",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      credentialConfigured: true,
      isDefault: true
    });
    window.vibcut!.providers.configure = vi.fn().mockResolvedValue(saved);
    window.vibcut!.providers.list = vi.fn()
      .mockResolvedValueOnce([])
      .mockRejectedValue(new Error(RAW_PROVIDER_ERROR));
    render(<ProviderSetupPanel />);
    const qwen = await screen.findByRole("group", { name: "通义千问配置" });
    const credential = within(qwen).getByLabelText("API Key");

    fireEvent.change(within(qwen).getByLabelText("Endpoint"), {
      target: { value: "https://dashscope.aliyuncs.com/compatible-mode/v1" }
    });
    fireEvent.change(within(qwen).getByLabelText("模型 ID"), { target: { value: "qwen-max" } });
    fireEvent.change(credential, { target: { value: "secret-key" } });
    fireEvent.click(within(qwen).getByRole("button", { name: "保存并测试" }));

    await waitFor(() => expect(credential).toHaveValue(""));
    expectSanitizedAlert(CONFIGURE_ERROR);
    expect(screen.queryByDisplayValue("secret-key")).not.toBeInTheDocument();
  });

  it("clears the API Key and redacts the error when configure rejects", async () => {
    window.vibcut!.providers.configure = vi.fn().mockRejectedValue(
      new Error(RAW_PROVIDER_ERROR)
    );
    window.vibcut!.providers.list = vi.fn().mockResolvedValue([]);
    render(<ProviderSetupPanel />);
    const qwen = await screen.findByRole("group", { name: "通义千问配置" });
    const credential = within(qwen).getByLabelText("API Key");

    fireEvent.change(within(qwen).getByLabelText("Endpoint"), {
      target: { value: "https://dashscope.aliyuncs.com/compatible-mode/v1" }
    });
    fireEvent.change(within(qwen).getByLabelText("模型 ID"), {
      target: { value: "qwen-max" }
    });
    fireEvent.change(credential, { target: { value: "secret-key" } });
    fireEvent.click(within(qwen).getByRole("button", { name: "保存并测试" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(CONFIGURE_ERROR));
    expectSanitizedAlert(CONFIGURE_ERROR);
    expect(credential).toHaveValue("");
    expect(screen.queryByDisplayValue("secret-key")).not.toBeInTheDocument();
  });

  it("exposes test, default, and credential clearing controls for saved Responses", async () => {
    const qwen = createProvider({
      id: "qwen-1",
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      authStatus: "connected",
      modelId: "qwen-max",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      credentialConfigured: true
    });
    const codex = createProvider({
      providerType: "Codex",
      preset: "codex-cli",
      authStatus: "connected",
      isDefault: true
    });
    window.vibcut!.providers.list = vi.fn().mockResolvedValue([codex, qwen]);
    window.vibcut!.providers.testConnection = vi.fn().mockResolvedValue(qwen);
    window.vibcut!.providers.clearCredential = vi.fn().mockResolvedValue({
      ...qwen,
      authStatus: "not_configured",
      credentialConfigured: false
    });
    window.vibcut!.providers.configure = vi.fn().mockResolvedValue({
      ...qwen,
      isDefault: true
    });
    render(<ProviderSetupPanel />);
    const form = await screen.findByRole("group", { name: "通义千问配置" });

    fireEvent.click(within(form).getByRole("button", { name: "测试连接" }));
    await waitFor(() => expect(window.vibcut?.providers.testConnection).toHaveBeenCalledWith("qwen-1"));
    fireEvent.click(within(form).getByRole("button", { name: "设为默认" }));
    await waitFor(() => expect(window.vibcut?.providers.configure).toHaveBeenCalled());
    fireEvent.click(within(form).getByRole("button", { name: "清除凭证" }));
    await waitFor(() => expect(window.vibcut?.providers.clearCredential).toHaveBeenCalledWith("qwen-1"));
  });

  it("keeps status truthful while changing the default", async () => {
    const codex = createProvider({
      providerType: "Codex",
      preset: "codex-cli",
      authStatus: "connected"
    });
    const currentDefault = createProvider({
      id: "custom-1",
      providerType: "ThirdPartyAPI",
      preset: "custom-responses",
      authStatus: "connected",
      modelId: "gpt-compatible",
      baseUrl: "https://api.example.com/v1",
      credentialConfigured: true,
      isDefault: true
    });
    const nextDefault = { ...codex, isDefault: true };
    let resolveSave: (value: ProviderConfigSummary) => void = () => undefined;
    window.vibcut!.providers.list = vi.fn()
      .mockResolvedValueOnce([currentDefault, codex])
      .mockResolvedValue([{ ...currentDefault, isDefault: false }, nextDefault]);
    window.vibcut!.providers.configure = vi.fn(() =>
      new Promise<ProviderConfigSummary>((resolve) => { resolveSave = resolve; })
    );
    render(<><ProviderSetupPanel /><ProviderStatusCard onConfigure={vi.fn()} /></>);

    const setDefault = await screen.findByRole("button", { name: "设 Codex 为默认" });
    fireEvent.click(setDefault);
    expect(screen.getByLabelText("Provider 状态")).toHaveTextContent("自定义 Responses 已连接");
    resolveSave(nextDefault);
    await waitFor(() => expect(screen.getByLabelText("Provider 状态")).toHaveTextContent("Codex 已连接"));
  });
});

function expectSanitizedAlert(expectedMessage: string) {
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent(expectedMessage);
  expect(alert).not.toHaveTextContent("SYNTHETIC_SECRET_SENTINEL");
  expect(alert).not.toHaveTextContent("https://private.example/v1");
  expect(alert).not.toHaveTextContent("Authorization");
}

function createProvider(overrides: Partial<ProviderConfigSummary>): ProviderConfigSummary {
  const providerType = overrides.providerType ?? "Codex";
  return {
    id: overrides.id ?? `${providerType}-${overrides.preset ?? "default"}`,
    providerType,
    displayName: overrides.displayName ?? providerType,
    authStatus: "not_configured",
    modelId: null,
    reasoningLevel: null,
    preset: providerType === "Codex" ? "codex-cli" : "claude-code-cli",
    baseUrl: null,
    lastError: null,
    credentialConfigured: false,
    isDefault: false,
    createdAt: 0,
    updatedAt: 0,
    ...overrides
  } as ProviderConfigSummary;
}
