import { useEffect } from "react";
import { Check, KeyRound } from "lucide-react";
import { getProviderLabel, getProviderStatusText, useProviderStore } from "./providerStore";
import type { ProviderType } from "../../shared/providers/types";

const providerTypes: ProviderType[] = ["Codex", "ClaudeCode", "ThirdPartyAPI"];

export function ProviderSetupPanel() {
  const { errorMessage, loadProviders, providers, saveDefaultProvider, status } =
    useProviderStore();

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  return (
    <section className="provider-setup" aria-label="Provider 设置">
      <header>
        <h2>Agent Runtime</h2>
        {status === "loading" ? <span>保存中</span> : null}
      </header>

      {errorMessage ? <p className="project-error">{errorMessage}</p> : null}

      <div className="provider-options">
        {providerTypes.map((providerType) => {
          const provider = providers.find((item) => item.providerType === providerType);
          const isDefault = provider?.isDefault ?? false;

          return (
            <button
              className={isDefault ? "provider-option is-default" : "provider-option"}
              key={providerType}
              onClick={() => void saveDefaultProvider({ providerType })}
              type="button"
            >
              {isDefault ? <Check aria-hidden="true" size={16} /> : <KeyRound size={16} />}
              <span>{getProviderLabel(providerType)}</span>
              <small>{getProviderStatusText(provider?.authStatus ?? "not_configured")}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}
