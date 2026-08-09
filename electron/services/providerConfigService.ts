import { and, desc, eq, isNull, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { AppDatabase } from "../db/client";
import { providerConfigs, type ProviderConfigRow } from "../db/schema";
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

const PROVIDER_LABELS: Record<ProviderType, string> = {
  Codex: "Codex",
  ClaudeCode: "Claude Code",
  ThirdPartyAPI: "第三方 API"
};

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
  private readonly responsesClient: ResponsesClient;

  constructor(responsesClient = new ResponsesClient()) {
    this.responsesClient = responsesClient;
  }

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
  private readonly database: AppDatabase;
  private readonly credentialVault: Pick<ProviderCredentialVault, "has" | "save" | "read" | "remove"> | null;
  private readonly detectionService: Pick<ProviderDetectionService, "detectCodex" | "detectClaudeCode">;
  private readonly connectionTester: ProviderConnectionTester;
  private readonly now: () => number;
  private readonly idFactory: () => string;

  constructor(options: ProviderConfigServiceOptions) {
    this.database = options.database;
    this.credentialVault = options.credentialVault ?? null;
    this.detectionService = options.detectionService ?? new ProviderDetectionService();
    this.connectionTester = options.connectionTester ?? new ResponsesConnectionTester();
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? randomUUID;
  }

  listProviders(): ProviderConfigSummary[] {
    const savedProviders = this.database.db
      .select()
      .from(providerConfigs)
      .orderBy(desc(providerConfigs.isDefault), desc(providerConfigs.updatedAt))
      .all();

    if (savedProviders.length === 0) {
      return (Object.keys(PROVIDER_LABELS) as ProviderType[]).map((providerType) => this.defaultSummary(providerType));
    }

    const summaries = savedProviders.map((provider) => this.toSummary(provider));
    const configuredPresets = new Set(
      summaries.map((provider) => `${provider.providerType}:${provider.preset}`)
    );
    const missingCliProviders = (['Codex', 'ClaudeCode'] as const).filter((providerType) => (
      !configuredPresets.has(`${providerType}:${DEFAULT_PROVIDER_PRESET[providerType]}`)
    ));

    return [...summaries, ...missingCliProviders.map((providerType) => this.defaultSummary(providerType))];
  }

  private defaultSummary(providerType: ProviderType): ProviderConfigSummary {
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

  getDefaultProvider(): ProviderConfigSummary | null {
    return this.listProviders().find((provider) => provider.isDefault) ?? null;
  }

  async configure(input: ConfigureProviderInput): Promise<ProviderConfigSummary> {
    const preset = input.preset ?? DEFAULT_PROVIDER_PRESET[input.providerType];
    if (!isProviderPresetForType(input.providerType, preset)) {
      throw new Error(`Preset "${preset}" is not valid for provider type "${input.providerType}"`);
    }

    const existing = this.findProvider(input.providerType, preset);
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

    const credentialConfigured = this.hasCredential(providerId);
    const candidate = this.toCandidateSummary({
      existing,
      providerId,
      providerType: input.providerType,
      preset,
      modelId: input.modelId,
      reasoningLevel: input.reasoningLevel,
      endpoint,
      credentialConfigured
    });
    const connection = await this.getConnectionStatus(candidate);

    try {
      return this.persistConfiguration(
        candidate,
        connection.status,
        connection.lastError,
        connection.credentialConfigured
      );
    } catch (error) {
      if (savedCredential) await this.restoreCredential(providerId, credentialBeforeSave);
      throw error;
    }
  }

  async testConnection(providerId: string): Promise<ProviderConfigSummary> {
    const provider = this.getProvider(providerId);
    const connection = await this.getConnectionStatus(provider);
    return this.persistConnectionStatus(
      provider,
      connection.status,
      connection.lastError,
      connection.credentialConfigured
    );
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
    const providers = this.listProviders();
    const refreshed: ProviderConfigSummary[] = [];
    for (const provider of providers) {
      if (provider.providerType === "Codex" || provider.providerType === "ClaudeCode") {
        const detection = await this.detectCliStatus(provider.providerType);
        const savedProvider = this.database.db
          .select({ id: providerConfigs.id })
          .from(providerConfigs)
          .where(eq(providerConfigs.id, provider.id))
          .get();
        refreshed.push(savedProvider
          ? this.persistConnectionStatus(provider, detection.status, detection.lastError)
          : { ...provider, authStatus: detection.status, lastError: detection.lastError });
      } else {
        refreshed.push(provider);
      }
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
    const shouldBecomeDefault = authStatus === "connected";
    const transaction = this.database.sqlite.transaction(() => {
      if (shouldBecomeDefault) {
        this.database.db.update(providerConfigs).set({ isDefault: 0 }).run();
      }
      const existing = this.database.db
        .select()
        .from(providerConfigs)
        .where(eq(providerConfigs.id, candidate.id))
        .get();
      const values = {
        providerType: candidate.providerType,
        displayName: candidate.displayName,
        authStatus,
        modelId: candidate.modelId,
        reasoningLevel: candidate.reasoningLevel,
        providerPreset: candidate.preset,
        baseUrl: candidate.baseUrl,
        lastError,
        credentialConfigured: credentialConfigured ? 1 : 0,
        isDefault: shouldBecomeDefault ? 1 : existing?.isDefault ?? 0,
        updatedAt: candidate.updatedAt
      };
      if (existing) {
        this.database.db.update(providerConfigs).set(values).where(eq(providerConfigs.id, candidate.id)).run();
      } else {
        this.database.db.insert(providerConfigs).values({
          id: candidate.id,
          ...values,
          createdAt: candidate.createdAt
        }).run();
      }
      return this.getProvider(candidate.id);
    });
    return transaction();
  }

  private persistConnectionStatus(
    provider: ProviderConfigSummary,
    authStatus: ProviderAuthStatus,
    lastError: string | null,
    credentialConfigured = provider.credentialConfigured
  ): ProviderConfigSummary {
    this.database.db.update(providerConfigs).set({
      authStatus,
      lastError,
      credentialConfigured: credentialConfigured ? 1 : 0,
      updatedAt: this.now()
    }).where(eq(providerConfigs.id, provider.id)).run();
    return this.getProvider(provider.id);
  }

  private async restoreCredential(providerId: string, previousCredential: string | null): Promise<void> {
    if (!this.credentialVault) return;
    if (previousCredential === null) {
      this.credentialVault.remove(providerId);
      return;
    }
    await this.credentialVault.save(providerId, previousCredential);
  }

  private findProvider(providerType: ProviderType, preset: ProviderPreset): ProviderConfigRow | undefined {
    const matchingPreset = and(
      eq(providerConfigs.providerType, providerType),
      eq(providerConfigs.providerPreset, preset)
    );
    const legacyPreset = and(
      eq(providerConfigs.providerType, providerType),
      isNull(providerConfigs.providerPreset)
    );
    return this.database.db
      .select()
      .from(providerConfigs)
      .where(preset === DEFAULT_PROVIDER_PRESET[providerType] ? or(matchingPreset, legacyPreset) : matchingPreset)
      .get();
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
    const credentialConfigured = this.hasCredential(row.id);
    let baseUrl = row.baseUrl;
    let endpointInvalid = false;
    if (baseUrl !== null) {
      try {
        baseUrl = normalizeResponsesBaseUrl(baseUrl);
      } catch {
        baseUrl = null;
        endpointInvalid = true;
      }
    }
    if (row.credentialConfigured !== Number(credentialConfigured) || endpointInvalid || baseUrl !== row.baseUrl) {
      this.database.db.update(providerConfigs).set({
        credentialConfigured: credentialConfigured ? 1 : 0,
        ...(endpointInvalid ? { baseUrl: null, lastError: "Provider endpoint invalid" } : {}),
        ...(baseUrl !== row.baseUrl && !endpointInvalid ? { baseUrl } : {}),
        updatedAt: this.now()
      }).where(eq(providerConfigs.id, row.id)).run();
    }
    return toSummary({
      ...row,
      baseUrl,
      credentialConfigured: credentialConfigured ? 1 : 0,
      ...(endpointInvalid ? { lastError: "Provider endpoint invalid" as const } : {})
    });
  }

  private getProvider(providerId: string): ProviderConfigSummary {
    const row = this.database.db
      .select()
      .from(providerConfigs)
      .where(eq(providerConfigs.id, providerId))
      .get();

    if (!row) {
      throw new Error(`Provider not found: ${providerId}`);
    }

    return this.toSummary(row);
  }
}

function toSummary(row: ProviderConfigRow): ProviderConfigSummary {
  return {
    id: row.id,
    providerType: row.providerType,
    displayName: row.displayName,
    authStatus: row.authStatus,
    modelId: row.modelId,
    reasoningLevel: row.reasoningLevel,
    preset: row.providerPreset ?? DEFAULT_PROVIDER_PRESET[row.providerType],
    baseUrl: row.baseUrl,
    lastError: row.lastError,
    credentialConfigured: row.credentialConfigured === 1,
    isDefault: row.isDefault === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
