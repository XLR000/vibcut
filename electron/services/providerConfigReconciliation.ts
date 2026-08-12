import type { ProviderConfigRow } from "../db/schema";
import {
  DEFAULT_PROVIDER_PRESET,
  isProviderPresetForType,
  type ProviderConfigSummary,
  type ProviderType
} from "../../src/shared/providers/types";
import { normalizeResponsesBaseUrl } from "./providers/responsesClient";

export const INVALID_PROVIDER_ENDPOINT_ERROR = "Provider endpoint invalid";
export const INVALID_PROVIDER_PRESET_ERROR = "Provider preset invalid";

export const PROVIDER_LABELS: Record<ProviderType, string> = {
  Codex: "Codex",
  ClaudeCode: "Claude Code",
  ThirdPartyAPI: "第三方 API"
};

export function createDefaultProviderSummary(providerType: ProviderType): ProviderConfigSummary {
  return {
    id: providerType,
    providerType,
    displayName: PROVIDER_LABELS[providerType],
    authStatus: "not_configured",
    modelId: null,
    reasoningLevel: null,
    preset: DEFAULT_PROVIDER_PRESET[providerType],
    baseUrl: null,
    lastError: null,
    credentialConfigured: false,
    isDefault: false,
    createdAt: 0,
    updatedAt: 0
  };
}

export function reconcileProviderConfig(
  row: ProviderConfigRow,
  vaultCredentialConfigured: boolean
): ProviderConfigSummary {
  const credentialConfigured = row.providerType === "ThirdPartyAPI" && vaultCredentialConfigured;
  let baseUrl = row.baseUrl;
  let authStatus = row.authStatus;
  let lastError = row.lastError;
  let isDefault = row.isDefault;
  const storedPreset = row.providerPreset ?? DEFAULT_PROVIDER_PRESET[row.providerType];
  const presetInvalid = !isProviderPresetForType(row.providerType, storedPreset);
  const providerPreset = presetInvalid
    ? DEFAULT_PROVIDER_PRESET[row.providerType]
    : storedPreset;

  if (presetInvalid) {
    authStatus = "error";
    lastError = INVALID_PROVIDER_PRESET_ERROR;
    isDefault = 0;
  }

  if (row.providerType === "ThirdPartyAPI") {
    try {
      baseUrl = row.baseUrl === null ? null : normalizeResponsesBaseUrl(row.baseUrl);
    } catch {
      baseUrl = null;
    }

    if (baseUrl === null && !presetInvalid) {
      authStatus = "error";
      lastError = INVALID_PROVIDER_ENDPOINT_ERROR;
    } else if (!credentialConfigured && !presetInvalid) {
      authStatus = "not_configured";
      lastError = null;
    }
  }

  if (authStatus !== "connected") isDefault = 0;

  return toProviderConfigSummary({
    ...row,
    providerPreset,
    baseUrl,
    authStatus,
    lastError,
    credentialConfigured: credentialConfigured ? 1 : 0,
    isDefault
  });
}

export function providerConfigNeedsReconciliation(
  row: ProviderConfigRow,
  summary: ProviderConfigSummary
): boolean {
  return row.baseUrl !== summary.baseUrl
    || (row.providerPreset ?? DEFAULT_PROVIDER_PRESET[row.providerType]) !== summary.preset
    || row.authStatus !== summary.authStatus
    || row.lastError !== summary.lastError
    || row.credentialConfigured !== Number(summary.credentialConfigured)
    || row.isDefault !== Number(summary.isDefault);
}

export function toProviderConfigSummary(row: ProviderConfigRow): ProviderConfigSummary {
  const storedPreset = row.providerPreset ?? DEFAULT_PROVIDER_PRESET[row.providerType];
  const preset = isProviderPresetForType(row.providerType, storedPreset)
    ? storedPreset
    : DEFAULT_PROVIDER_PRESET[row.providerType];
  return {
    id: row.id,
    providerType: row.providerType,
    displayName: row.displayName,
    authStatus: row.authStatus,
    modelId: row.modelId,
    reasoningLevel: row.reasoningLevel,
    preset,
    baseUrl: row.baseUrl,
    lastError: row.lastError,
    credentialConfigured: row.credentialConfigured === 1,
    isDefault: row.isDefault === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
