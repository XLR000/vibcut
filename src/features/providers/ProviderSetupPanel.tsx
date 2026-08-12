import { useEffect } from "react";
import type { ProviderPreset } from "../../shared/providers/types";
import { CliProviderCard } from "./CliProviderCard";
import { CloudPrivacySettings } from "./CloudPrivacySettings";
import { ResponsesProviderForm } from "./ResponsesProviderForm";
import { useProviderStore } from "./providerStore";

const RESPONSE_PRESETS = ["qwen-bailian", "custom-responses"] as const;

export function ProviderSetupPanel() {
  const store = useProviderStore();
  const busy = !["idle", "ready", "error"].includes(store.status);

  useEffect(() => {
    if (store.status === "idle") void store.refreshProviders();
  }, [store.refreshProviders, store.status]);

  const findPreset = (preset: ProviderPreset) =>
    store.providers.find((provider) => provider.preset === preset);

  return (
    <section className="provider-setup" aria-label="Provider 设置">
      <header className="provider-section-heading">
        <div>
          <p className="eyebrow">Agent Runtime</p>
          <h2>Provider</h2>
        </div>
        <span className="provider-operation" aria-live="polite">
          {getOperationText(store.status)}
        </span>
      </header>

      {store.errorMessage ? <p className="project-error" role="alert">{store.errorMessage}</p> : null}

      <div className="provider-options">
        <CliProviderCard
          busy={busy}
          onRefresh={store.refreshProviders}
          onSetDefault={store.configureProvider}
          provider={findPreset("codex-cli")}
          providerType="Codex"
        />
        <CliProviderCard
          busy={busy}
          onRefresh={store.refreshProviders}
          onSetDefault={store.configureProvider}
          provider={findPreset("claude-code-cli")}
          providerType="ClaudeCode"
        />
        {RESPONSE_PRESETS.map((preset) => (
          <ResponsesProviderForm
            busy={busy}
            key={preset}
            onClear={store.clearCredential}
            onConfigure={store.configureProvider}
            onTest={store.testProvider}
            preset={preset}
            provider={findPreset(preset)}
            status={store.status}
          />
        ))}
      </div>

      <CloudPrivacySettings hasConnectedProvider={store.providers.some(
        (provider) => provider.authStatus === "connected"
      )} />
    </section>
  );
}

function getOperationText(status: ReturnType<typeof useProviderStore.getState>["status"]): string {
  if (status === "loading") return "载入中";
  if (status === "refreshing") return "检测中";
  if (status === "saving") return "保存中";
  if (status === "testing") return "测试中";
  if (status === "clearing") return "清除中";
  return "";
}
