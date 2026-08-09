import { useEffect } from "react";
import { Check, KeyRound } from "lucide-react";
import { getProviderLabel, getProviderStatusText, useProviderStore } from "./providerStore";
import type { ProviderType } from "../../shared/providers/types";

const providerTypes: ProviderType[] = ["Codex", "ClaudeCode", "ThirdPartyAPI"];

export function ProviderSetupPanel() {
  const { errorMessage, loadProviders, providers, saveDefaultProvider, status } =
    useProviderStore();

  useEffect(() => {
    if (status === "idle") void loadProviders();
  }, [loadProviders, status]);

  return (
    <section className="provider-setup" aria-label="Provider 设置">
      <header>
        <h2>Agent Runtime</h2>
        {status === "saving" ? <span>保存中</span> : null}
      </header>

      {errorMessage ? <p className="project-error">{errorMessage}</p> : null}

      <div className="provider-options">
        {providerTypes.map((providerType) => {
          const provider = providers.find((item) => item.providerType === providerType);
          const isDefault = provider?.isDefault ?? false;
          const label = getProviderLabel(providerType);
          const statusText = getProviderStatusText(provider?.authStatus ?? "not_configured");

          return (
            <button
              aria-label={`${label} ${statusText}`}
              className={isDefault ? "provider-option is-default" : "provider-option"}
              disabled={status === "loading" || status === "saving"}
              key={providerType}
              onClick={() => void saveDefaultProvider({ providerType })}
              type="button"
            >
              {isDefault ? <Check aria-hidden="true" size={16} /> : <KeyRound size={16} />}
              <span>{label}</span>
              <small>{statusText}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}
