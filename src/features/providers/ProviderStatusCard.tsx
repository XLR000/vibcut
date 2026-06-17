import { useProviderStore, getProviderLabel, getProviderStatusText } from "./providerStore";
import type { ProviderType } from "../../shared/providers/types";

const providerTypes: ProviderType[] = ["Codex", "ClaudeCode", "ThirdPartyAPI"];

export function ProviderStatusCard() {
  const providers = useProviderStore((state) => state.providers);
  const pendingProviderType = useProviderStore((state) => state.pendingProviderType);
  const storeStatus = useProviderStore((state) => state.status);

  return (
    <div className="status-pills" aria-label="Provider 状态">
      {providerTypes.map((providerType) => {
        const provider = providers.find((item) => item.providerType === providerType);
        const label = getProviderLabel(providerType);
        const status =
          storeStatus === "loading" && pendingProviderType === providerType
            ? "connecting"
            : (provider?.authStatus ?? "not_configured");
        const statusText = getProviderStatusText(status);
        const suffix = provider?.isDefault ? `默认/${statusText}` : statusText;

        return <span key={providerType}>{`${label} ${suffix}`}</span>;
      })}
    </div>
  );
}
