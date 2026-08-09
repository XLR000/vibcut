import { randomUUID } from "node:crypto";
import type { ProviderConfigRow } from "../db/schema";
import type { AppDatabase } from "../db/client";
import {
  DEFAULT_PROVIDER_PRESET,
  isProviderPresetForType,
  type ConfigureProviderInput,
  type ProviderConfigSummary,
  type ProviderAuthStatus,
  type ProviderPreset,
  type ProviderType
} from "../../src/shared/providers/types";
import type { ProviderCredentialVault } from "../security/providerCredentialVault";
import { ProviderDetectionService, type CliProviderStatus } from "./providers/providerDetectionService";
import { normalizeResponsesBaseUrl, ResponsesClient } from "./providers/responsesClient";
import { ProviderConfigRepository } from "./providerConfigRepository";
import { createDefaultProviderSummary, PROVIDER_LABELS } from "./providerConfigReconciliation";

export interface ProviderConfigServiceOptions {
  database: AppDatabase;
  credentialVault?: Pick<ProviderCredentialVault, "has" | "save" | "read" | "remove">;
  detectionService?: Pick<ProviderDetectionService, "detectCodex" | "detectClaudeCode">;
  connectionTester?: ProviderConnectionTester;
  now?: () => number;
  idFactory?: () => string;
}

export interface ProviderConnectionTester {
  test(input: { provider: ProviderConfigSummary; apiKey: string }): Promise<void>;
}

class ResponsesConnectionTester implements ProviderConnectionTester {
  constructor(private readonly responsesClient = new ResponsesClient()) {}

  async test({ provider, apiKey }: { provider: ProviderConfigSummary; apiKey: string }): Promise<void> {
    if (!provider.baseUrl || !provider.modelId) throw new Error("Provider connection failed");
    await this.responsesClient.create({
      baseUrl: provider.baseUrl,
      apiKey,
      model: provider.modelId,
      input: "Respond with OK.",
      reasoningEffort: provider.reasoningLevel
    });
  }
}

export class ProviderConfigService {
  private readonly credentialVault: Pick<ProviderCredentialVault, "has" | "save" | "read" | "remove"> | null;
  private readonly detectionService: Pick<ProviderDetectionService, "detectCodex" | "detectClaudeCode">;
  private readonly connectionTester: ProviderConnectionTester;
  private readonly idFactory: () => string;
  private readonly now: () => number;
  private readonly repository: ProviderConfigRepository;

  constructor(options: ProviderConfigServiceOptions) {
    const now = options.now ?? Date.now;
    this.credentialVault = options.credentialVault ?? null;
    this.detectionService = options.detectionService ?? new ProviderDetectionService();
    this.connectionTester = options.connectionTester ?? new ResponsesConnectionTester();
    this.idFactory = options.idFactory ?? randomUUID;
    this.now = now;
    this.repository = new ProviderConfigRepository(options.database, now);
  }

  listProviders(): ProviderConfigSummary[] {
    const savedProviders = this.repository.list().map((provider) => this.toSummary(provider));
    if (savedProviders.length === 0) {
      return (Object.keys(PROVIDER_LABELS) as ProviderType[]).map(createDefaultProviderSummary);
    }

    const configuredPresets = new Set(
      savedProviders.map((provider) => `${provider.providerType}:${provider.preset}`)
    );
    const missingCliProviders = (["Codex", "ClaudeCode"] as const).filter((providerType) => (
      !configuredPresets.has(`${providerType}:${DEFAULT_PROVIDER_PRESET[providerType]}`)
    ));
    return [...savedProviders, ...missingCliProviders.map(createDefaultProviderSummary)];
  }

  getDefaultProvider(): ProviderConfigSummary | null {
    return this.listProviders().find((provider) => provider.isDefault) ?? null;
  }

  async configure(input: ConfigureProviderInput): Promise<ProviderConfigSummary> {
    const preset = input.preset ?? DEFAULT_PROVIDER_PRESET[input.providerType];
    if (!isProviderPresetForType(input.providerType, preset)) {
      throw new Error(`Preset "${preset}" is not valid for provider type "${input.providerType}"`);
    }

    const existing = this.repository.find(input.providerType, preset);
    const providerId = existing?.id ?? this.idFactory();
    const endpoint = input.providerType === "ThirdPartyAPI"
      ? this.normalizeEndpoint(input.endpoint ?? existing?.baseUrl)
      : undefined;
    const credential = input.providerType === "ThirdPartyAPI" ? input.apiKey : undefined;
    const credentialBeforeSave = credential === undefined || !this.credentialVault
      ? null
      : await this.credentialVault.read(providerId);
    let savedCredential = false;
    if (credential !== undefined) {
      if (!this.credentialVault) throw new Error("Provider credential vault is unavailable");
      await this.credentialVault.save(providerId, credential);
      savedCredential = true;
    }

    const candidate = this.toCandidateSummary({
      existing,
      providerId,
      providerType: input.providerType,
      preset,
      modelId: input.modelId,
      reasoningLevel: input.reasoningLevel,
      endpoint,
      credentialConfigured: this.hasCredential(providerId)
    });
    const connection = await this.getConnectionStatus(candidate);

    try {
      return this.persistConfiguration(candidate, connection.status, connection.lastError, connection.credentialConfigured);
    } catch (error) {
      if (savedCredential) await this.restoreCredential(providerId, credentialBeforeSave);
      throw error;
    }
  }

  async testConnection(providerId: string): Promise<ProviderConfigSummary> {
    const provider = this.getProvider(providerId);
    const connection = await this.getConnectionStatus(provider);
    return this.persistConnectionStatus(provider, connection.status, connection.lastError, connection.credentialConfigured);
  }

  async clearCredential(providerId: string): Promise<ProviderConfigSummary> {
    if (!this.credentialVault) throw new Error("Provider credential vault is unavailable");
    const provider = this.getProvider(providerId);
    const previousCredential = await this.credentialVault.read(providerId);
    this.credentialVault.remove(providerId);
    try {
      return this.persistConnectionStatus(provider, "not_configured", null, false);
    } catch (error) {
      if (previousCredential !== null) await this.credentialVault.save(providerId, previousCredential);
      throw error;
    }
  }

  async refreshStatuses(): Promise<ProviderConfigSummary[]> {
    const refreshed: ProviderConfigSummary[] = [];
    for (const provider of this.listProviders()) {
      if (provider.providerType === "ThirdPartyAPI") {
        refreshed.push(provider);
        continue;
      }
      const detection = await this.detectCliStatus(provider.providerType);
      refreshed.push(this.repository.exists(provider.id)
        ? this.persistConnectionStatus(provider, detection.status, detection.lastError)
        : { ...provider, authStatus: detection.status, lastError: detection.lastError });
    }
    return refreshed;
  }

  private async detectCliStatus(providerType: "Codex" | "ClaudeCode"): Promise<{
    status: ProviderAuthStatus;
    lastError: string | null;
  }> {
    try {
      const detection = providerType === "Codex"
        ? await this.detectionService.detectCodex()
        : await this.detectionService.detectClaudeCode();
      return { status: detection.status, lastError: null };
    } catch {
      return { status: "error", lastError: "Provider detection failed" };
    }
  }

  private async getConnectionStatus(provider: ProviderConfigSummary): Promise<{
    status: ProviderAuthStatus;
    lastError: string | null;
    credentialConfigured?: boolean;
  }> {
    if (provider.providerType === "Codex" || provider.providerType === "ClaudeCode") {
      const detection: CliProviderStatus = provider.providerType === "Codex"
        ? await this.detectionService.detectCodex()
        : await this.detectionService.detectClaudeCode();
      return { status: detection.status, lastError: null };
    }
    if (!provider.credentialConfigured || !this.credentialVault) {
      return { status: "not_configured", lastError: null, credentialConfigured: false };
    }
    try {
      const apiKey = await this.credentialVault.read(provider.id);
      if (!apiKey) return { status: "not_configured", lastError: null, credentialConfigured: false };
      await this.connectionTester.test({ provider, apiKey });
      return { status: "connected", lastError: null, credentialConfigured: true };
    } catch {
      return {
        status: "error",
        lastError: "Provider connection failed",
        credentialConfigured: this.hasCredential(provider.id)
      };
    }
  }

  private toCandidateSummary(input: {
    existing: ProviderConfigRow | undefined;
    providerId: string;
    providerType: ProviderType;
    preset: ProviderPreset;
    modelId: string | undefined;
    reasoningLevel: "low" | "medium" | "high" | undefined;
    endpoint: string | undefined;
    credentialConfigured: boolean;
  }): ProviderConfigSummary {
    const timestamp = this.now();
    return {
      id: input.providerId,
      providerType: input.providerType,
      displayName: PROVIDER_LABELS[input.providerType],
      authStatus: input.existing?.authStatus ?? "not_configured",
      modelId: input.modelId ?? input.existing?.modelId ?? null,
      reasoningLevel: input.reasoningLevel ?? input.existing?.reasoningLevel ?? null,
      preset: input.preset,
      baseUrl: input.endpoint ?? input.existing?.baseUrl ?? null,
      lastError: null,
      credentialConfigured: input.credentialConfigured,
      isDefault: false,
      createdAt: input.existing?.createdAt ?? timestamp,
      updatedAt: timestamp
    };
  }

  private persistConfiguration(
    candidate: ProviderConfigSummary,
    authStatus: ProviderAuthStatus,
    lastError: string | null,
    credentialConfigured = candidate.credentialConfigured
  ): ProviderConfigSummary {
    return this.toSummary(this.repository.saveConfiguration(candidate, authStatus, lastError, credentialConfigured));
  }

  private persistConnectionStatus(
    provider: ProviderConfigSummary,
    authStatus: ProviderAuthStatus,
    lastError: string | null,
    credentialConfigured = provider.credentialConfigured
  ): ProviderConfigSummary {
    return this.toSummary(this.repository.saveConnectionStatus(provider, authStatus, lastError, credentialConfigured));
  }

  private async restoreCredential(providerId: string, previousCredential: string | null): Promise<void> {
    if (!this.credentialVault) return;
    if (previousCredential === null) {
      this.credentialVault.remove(providerId);
      return;
    }
    await this.credentialVault.save(providerId, previousCredential);
  }

  private normalizeEndpoint(endpoint: string | null | undefined): string | undefined {
    if (endpoint === undefined || endpoint === null) return undefined;
    return normalizeResponsesBaseUrl(endpoint);
  }

  private hasCredential(providerId: string): boolean {
    try {
      return this.credentialVault?.has(providerId) ?? false;
    } catch {
      return false;
    }
  }

  private toSummary(row: ProviderConfigRow): ProviderConfigSummary {
    return this.repository.reconcile(row, this.hasCredential(row.id));
  }

  private getProvider(providerId: string): ProviderConfigSummary {
    return this.toSummary(this.repository.require(providerId));
  }
}
