import { useProviderStore, getProviderLabel } from "./providerStore";
import type { ProviderType } from "../../shared/providers/types";

const providerTypes: ProviderType[] = ["Codex", "ClaudeCode", "ThirdPartyAPI"];

export function ProviderStatusCard() {
  const providers = useProviderStore((state) => state.providers);

  return (
    <div className="status-pills" aria-label="Provider 状态">
      {providerTypes.map((providerType) => {
        const provider = providers.find((item) => item.providerType === providerType);
        const label = getProviderLabel(providerType);
        const statusText = provider?.isDefault ? "默认" : "未配置";

        return <span key={providerType}>{`${label} ${statusText}`}</span>;
      })}
    </div>
  );
}
