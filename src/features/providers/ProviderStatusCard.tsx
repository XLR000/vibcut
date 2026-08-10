import { Settings } from "lucide-react";
import { getProviderLabel, getProviderStatusText, useProviderStore } from "./providerStore";

interface ProviderStatusCardProps {
  onConfigure: () => void;
}

export function ProviderStatusCard({ onConfigure }: ProviderStatusCardProps) {
  const providers = useProviderStore((state) => state.providers);
  const activeProvider = providers.find((provider) => provider.isDefault)
    ?? providers.find((provider) => provider.authStatus === "connected");

  if (!activeProvider) {
    return (
      <section className="provider-onboarding" aria-label="Provider 状态">
        <p>
          <strong>选择 Provider</strong>
          <span>Codex · Claude Code · 通义千问 · 自定义 Responses</span>
        </p>
        <button className="secondary-button" onClick={onConfigure} type="button">
          <Settings aria-hidden="true" size={14} />
          配置 Provider
        </button>
      </section>
    );
  }

  return (
    <div className="status-pills" aria-label="Provider 状态">
      <span>{`${getProviderLabel(activeProvider.providerType, activeProvider.preset)} ${getProviderStatusText(activeProvider.authStatus)}`}</span>
    </div>
  );
}
