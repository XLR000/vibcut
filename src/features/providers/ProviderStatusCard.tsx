import { getProviderLabel, getProviderStatusText, useProviderStore } from "./providerStore";

export function ProviderStatusCard() {
  const providers = useProviderStore((state) => state.providers);
  const activeProvider = providers.find((provider) => provider.isDefault)
    ?? providers.find((provider) => provider.authStatus === "connected");

  return (
    <div className="status-pills" aria-label="Provider 状态">
      <span>
        {activeProvider
          ? `${getProviderLabel(activeProvider.providerType, activeProvider.preset)} ${getProviderStatusText(activeProvider.authStatus)}`
          : "Agent Runtime 未连接"}
      </span>
    </div>
  );
}
