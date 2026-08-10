import { Check, KeyRound, PlugZap, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type {
  ConfigureProviderInput,
  ProviderConfigSummary,
  ProviderPreset
} from "../../shared/providers/types";
import { getProviderLabel, getProviderStatusText } from "./providerStore";

type ResponsesPreset = Extract<ProviderPreset, "qwen-bailian" | "custom-responses">;
type ReasoningLevel = "low" | "medium" | "high";

interface ResponsesProviderFormProps {
  preset: ResponsesPreset;
  provider: ProviderConfigSummary | undefined;
  status: string;
  busy: boolean;
  onConfigure: (input: ConfigureProviderInput) => Promise<ProviderConfigSummary | null>;
  onTest: (providerId: string) => Promise<ProviderConfigSummary | null>;
  onClear: (providerId: string) => Promise<ProviderConfigSummary | null>;
}

interface FormErrors {
  endpoint?: string;
  modelId?: string;
  apiKey?: string;
}

export function ResponsesProviderForm({
  preset,
  provider,
  status,
  busy,
  onConfigure,
  onTest,
  onClear
}: ResponsesProviderFormProps) {
  const label = getProviderLabel("ThirdPartyAPI", preset);
  const fieldId = (field: string) => `${preset}-${field}`;
  const [endpoint, setEndpoint] = useState(provider?.baseUrl ?? "");
  const [modelId, setModelId] = useState(provider?.modelId ?? "");
  const [reasoningLevel, setReasoningLevel] = useState<ReasoningLevel>(
    (provider?.reasoningLevel as ReasoningLevel | null) ?? "medium"
  );
  const [apiKey, setApiKey] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});

  useEffect(() => {
    setEndpoint(provider?.baseUrl ?? "");
    setModelId(provider?.modelId ?? "");
    setReasoningLevel((provider?.reasoningLevel as ReasoningLevel | null) ?? "medium");
  }, [provider?.baseUrl, provider?.modelId, provider?.reasoningLevel, provider?.updatedAt]);

  const configure = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validateResponsesForm(endpoint, modelId, apiKey, provider?.credentialConfigured ?? false);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    try {
      await onConfigure({
        providerType: "ThirdPartyAPI",
        preset,
        endpoint: endpoint.trim(),
        modelId: modelId.trim(),
        reasoningLevel,
        ...(apiKey ? { apiKey } : {})
      });
    } catch {
      // The provider store owns the user-facing error state.
    } finally {
      setApiKey("");
    }
  };

  const setDefault = async () => {
    if (!provider?.baseUrl || !provider.modelId) return;
    await onConfigure({
      providerType: "ThirdPartyAPI",
      preset,
      endpoint: provider.baseUrl,
      modelId: provider.modelId,
      reasoningLevel: (provider.reasoningLevel as ReasoningLevel | null) ?? "medium"
    });
  };

  const authStatus = provider?.authStatus ?? "not_configured";

  return (
    <form className="provider-card responses-provider" onSubmit={configure}>
      <fieldset aria-label={`${label}配置`}>
        <legend className="provider-card-heading">
          <span className="provider-title"><PlugZap aria-hidden="true" size={16} /><h3>{label}</h3></span>
          <span className={`provider-status is-${authStatus}`}>{getProviderStatusText(authStatus)}</span>
        </legend>

        <div className="provider-field">
          <label htmlFor={fieldId("endpoint")}>Endpoint</label>
          <input id={fieldId("endpoint")} autoCapitalize="none" onChange={(event) => setEndpoint(event.target.value)} spellCheck={false} value={endpoint} />
          {errors.endpoint ? <small className="field-error">{errors.endpoint}</small> : null}
        </div>
        <div className="provider-field">
          <label htmlFor={fieldId("model")}>模型 ID</label>
          <input id={fieldId("model")} autoCapitalize="none" onChange={(event) => setModelId(event.target.value)} spellCheck={false} value={modelId} />
          {errors.modelId ? <small className="field-error">{errors.modelId}</small> : null}
        </div>
        <div className="provider-field">
          <label htmlFor={fieldId("reasoning")}>推理强度</label>
          <select id={fieldId("reasoning")} onChange={(event) => setReasoningLevel(event.target.value as ReasoningLevel)} value={reasoningLevel}>
            <option value="low">低</option>
            <option value="medium">中</option>
            <option value="high">高</option>
          </select>
        </div>
        <div className="provider-field">
          <label htmlFor={fieldId("credential")}>API Key</label>
          <span className="credential-input">
            <KeyRound aria-hidden="true" size={15} />
            <input
              autoComplete="new-password"
              id={fieldId("credential")}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={provider?.credentialConfigured ? "已安全保存" : "输入 API Key"}
              type="password"
              value={apiKey}
            />
          </span>
          {errors.apiKey ? <small className="field-error">{errors.apiKey}</small> : null}
          <small className="credential-note">保存在系统加密存储中，保存后不回显</small>
        </div>

        {provider?.lastError ? <p className="project-error">{provider.lastError}</p> : null}
        <div className="provider-actions">
          <button className="primary-button" disabled={busy} type="submit">
            <PlugZap aria-hidden="true" size={14} />
            {status === "saving" ? "保存中" : "保存并测试"}
          </button>
          <button className="secondary-button" disabled={busy || !provider} onClick={() => provider && void onTest(provider.id)} type="button">
            测试连接
          </button>
          <button className="secondary-button" disabled={busy || provider?.authStatus !== "connected" || provider.isDefault} onClick={() => void setDefault()} type="button">
            <Check aria-hidden="true" size={14} />
            {provider?.isDefault ? "当前默认" : "设为默认"}
          </button>
          <button className="danger-button" disabled={busy || !provider?.credentialConfigured} onClick={() => provider && void onClear(provider.id)} type="button">
            <Trash2 aria-hidden="true" size={14} />
            清除凭证
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function validateResponsesForm(
  endpoint: string,
  modelId: string,
  apiKey: string,
  credentialConfigured: boolean
): FormErrors {
  const errors: FormErrors = {};
  if (!endpoint.trim()) errors.endpoint = "请输入 Endpoint";
  else {
    try {
      const url = new URL(endpoint.trim());
      const localHttp = url.protocol === "http:"
        && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
      if (url.protocol !== "https:" && !localHttp) {
        errors.endpoint = "仅支持 HTTPS 或本机 HTTP Endpoint";
      } else if (url.username || url.password || url.search || url.hash) {
        errors.endpoint = "Endpoint 不可包含凭证、查询或片段";
      }
    } catch {
      errors.endpoint = "请输入有效的 Endpoint";
    }
  }
  if (!modelId.trim()) errors.modelId = "请输入模型 ID";
  if (!credentialConfigured && !apiKey) errors.apiKey = "请输入 API Key";
  return errors;
}
