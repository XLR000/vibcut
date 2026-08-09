import { and, desc, eq, isNull, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { AppDatabase } from "../db/client";
import { providerConfigs, type ProviderConfigRow } from "../db/schema";
import {
  DEFAULT_PROVIDER_PRESET,
  isProviderPresetForType,
  type ProviderConfigSummary,
  type ProviderType,
  type SaveProviderConfigInput
} from "../../src/shared/providers/types";

const PROVIDER_LABELS: Record<ProviderType, string> = {
  Codex: "Codex",
  ClaudeCode: "Claude Code",
  ThirdPartyAPI: "第三方 API"
};

export interface ProviderConfigServiceOptions {
  database: AppDatabase;
  now?: () => number;
  idFactory?: () => string;
}

export class ProviderConfigService {
  private readonly database: AppDatabase;
  private readonly now: () => number;
  private readonly idFactory: () => string;

  constructor(options: ProviderConfigServiceOptions) {
    this.database = options.database;
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? randomUUID;
  }

  listProviders(): ProviderConfigSummary[] {
    const savedProviders = this.database.db
      .select()
      .from(providerConfigs)
      .orderBy(desc(providerConfigs.isDefault), desc(providerConfigs.updatedAt))
      .all();

    if (savedProviders.length > 0) {
      return savedProviders.map(toSummary);
    }

    return (Object.keys(PROVIDER_LABELS) as ProviderType[]).map((providerType) => ({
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
    }));
  }

  getDefaultProvider(): ProviderConfigSummary | null {
    return this.listProviders().find((provider) => provider.isDefault) ?? null;
  }

  saveDefaultProvider(input: SaveProviderConfigInput): ProviderConfigSummary {
    const timestamp = this.now();
    const preset = input.preset ?? DEFAULT_PROVIDER_PRESET[input.providerType];
    if (!isProviderPresetForType(input.providerType, preset)) {
      throw new Error(`Preset "${preset}" is not valid for provider type "${input.providerType}"`);
    }

    const existingProviderCondition = and(
      eq(providerConfigs.providerType, input.providerType),
      eq(providerConfigs.providerPreset, preset)
    );
    const legacyProviderCondition = and(
      eq(providerConfigs.providerType, input.providerType),
      isNull(providerConfigs.providerPreset)
    );
    const existing = this.database.db
      .select()
      .from(providerConfigs)
      .where(
        preset === DEFAULT_PROVIDER_PRESET[input.providerType]
          ? or(existingProviderCondition, legacyProviderCondition)
          : existingProviderCondition
      )
      .get();

    this.database.db.update(providerConfigs).set({ isDefault: 0 }).run();

    if (existing) {
      this.database.db
        .update(providerConfigs)
        .set({
          authStatus: existing.authStatus,
          modelId: input.modelId ?? existing.modelId,
          reasoningLevel: input.reasoningLevel ?? existing.reasoningLevel,
          providerPreset: preset,
          isDefault: 1,
          updatedAt: timestamp
        })
        .where(eq(providerConfigs.id, existing.id))
        .run();
      return this.getProvider(existing.id);
    }

    const row = {
      id: this.idFactory(),
      providerType: input.providerType,
      displayName: PROVIDER_LABELS[input.providerType],
      authStatus: "not_configured" as const,
      modelId: input.modelId ?? null,
      reasoningLevel: input.reasoningLevel ?? null,
      providerPreset: preset,
      baseUrl: null,
      lastError: null,
      credentialConfigured: 0,
      isDefault: 1,
      createdAt: timestamp,
      updatedAt: timestamp
    };

    this.database.db.insert(providerConfigs).values(row).run();
    return toSummary(row);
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

    return toSummary(row);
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
