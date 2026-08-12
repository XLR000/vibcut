import { describe, expect, it } from "vitest";
import type { ProviderConfigRow } from "../db/schema";
import {
  INVALID_PROVIDER_ENDPOINT_ERROR,
  INVALID_PROVIDER_PRESET_ERROR,
  reconcileProviderConfig
} from "./providerConfigReconciliation";

describe("reconcileProviderConfig", () => {
  it("revokes a connected third-party default when the vault credential is missing", () => {
    expect(reconcileProviderConfig(providerRow(), false)).toMatchObject({
      credentialConfigured: false,
      authStatus: "not_configured",
      lastError: null,
      isDefault: false
    });
  });

  it("redacts an invalid third-party endpoint and revokes its default", () => {
    expect(reconcileProviderConfig(providerRow({
      baseUrl: "https://legacy-user@api.example.com/v1?query=example"
    }), true)).toMatchObject({
      credentialConfigured: true,
      baseUrl: null,
      authStatus: "error",
      lastError: INVALID_PROVIDER_ENDPOINT_ERROR,
      isDefault: false
    });
  });

  it("revokes every default whose status is no longer connected", () => {
    expect(reconcileProviderConfig(providerRow({
      providerType: "Codex",
      providerPreset: "codex-cli",
      baseUrl: null,
      authStatus: "unavailable"
    }), false)).toMatchObject({ authStatus: "unavailable", isDefault: false });
  });

  it("normalizes a mismatched persisted preset to error and revokes its default", () => {
    expect(reconcileProviderConfig(providerRow({
      providerType: "Codex",
      providerPreset: "claude-code-cli",
      baseUrl: null
    }), false)).toMatchObject({
      providerType: "Codex",
      preset: "codex-cli",
      authStatus: "error",
      lastError: INVALID_PROVIDER_PRESET_ERROR,
      isDefault: false
    });
  });
});

function providerRow(values: Partial<ProviderConfigRow> = {}): ProviderConfigRow {
  return {
    id: "provider-1",
    providerType: "ThirdPartyAPI",
    displayName: "Third-party API",
    authStatus: "connected",
    modelId: "gpt-compatible",
    reasoningLevel: null,
    providerPreset: "custom-responses",
    baseUrl: "https://api.example.com/v1",
    lastError: null,
    credentialConfigured: 1,
    isDefault: 1,
    createdAt: 1,
    updatedAt: 1,
    ...values
  };
}
