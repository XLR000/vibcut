import { Check, RefreshCw, Terminal } from "lucide-react";
import type {
  ConfigureProviderInput,
  ProviderConfigSummary,
  ProviderType
} from "../../shared/providers/types";
import { getProviderLabel, getProviderStatusText } from "./providerStore";

interface CliProviderCardProps {
  providerType: Extract<ProviderType, "Codex" | "ClaudeCode">;
  provider: ProviderConfigSummary | undefined;
  busy: boolean;
  onRefresh: () => Promise<void>;
  onSetDefault: (input: ConfigureProviderInput) => Promise<ProviderConfigSummary | null>;
}

export function CliProviderCard({
  providerType,
  provider,
  busy,
  onRefresh,
  onSetDefault
}: CliProviderCardProps) {
  const label = getProviderLabel(providerType);
  const status = provider?.authStatus ?? "not_configured";
  const connected = status === "connected";
  const defaultInput: ConfigureProviderInput = providerType === "Codex"
    ? { providerType: "Codex", preset: "codex-cli" }
    : { providerType: "ClaudeCode", preset: "claude-code-cli" };

  return (
    <article aria-label={`${label} 配置`} className="provider-card provider-cli-card">
      <header className="provider-card-heading">
        <span className="provider-title">
          <Terminal aria-hidden="true" size={16} />
          <h3>{label}</h3>
        </span>
        <span className={`provider-status is-${status}`}>{getProviderStatusText(status)}</span>
      </header>
      <p className="provider-detail">{getCliDetail(label, provider)}</p>
      <div className="provider-actions">
        <button className="secondary-button" disabled={busy} onClick={() => void onRefresh()} type="button">
          <RefreshCw aria-hidden="true" size={14} />
          重新检测
        </button>
        <button
          aria-label={`设 ${label} 为默认`}
          className="secondary-button"
          disabled={busy || !connected || provider?.isDefault}
          onClick={() => void onSetDefault(defaultInput)}
          type="button"
        >
          <Check aria-hidden="true" size={14} />
          {provider?.isDefault ? "当前默认" : "设为默认"}
        </button>
      </div>
    </article>
  );
}

function getCliDetail(label: string, provider: ProviderConfigSummary | undefined): string {
  if (provider?.authStatus === "unavailable") return "未安装，无法使用";
  if (provider?.authStatus === "connected") return "本机 CLI 已连接";
  if (provider?.authStatus === "error") return provider.lastError ?? "检测失败，可重新检测";
  return `未登录，请在 ${label} CLI 完成登录`;
}
