import { and, desc, eq, isNull, or } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { providerConfigs, type ProviderConfigRow } from "../db/schema";
import {
  DEFAULT_PROVIDER_PRESET,
  type ProviderConfigSummary,
  type ProviderAuthStatus,
  type ProviderPreset,
  type ProviderType
} from "../../src/shared/providers/types";
import {
  providerConfigNeedsReconciliation,
  reconcileProviderConfig,
  toProviderConfigSummary
} from "./providerConfigReconciliation";

export class ProviderConfigRepository {
  constructor(
    private readonly database: AppDatabase,
    private readonly now: () => number
  ) {}

  list(): ProviderConfigRow[] {
    return this.database.db.select().from(providerConfigs).orderBy(
      desc(providerConfigs.isDefault),
      desc(providerConfigs.updatedAt)
    ).all();
  }

  require(providerId: string): ProviderConfigRow {
    const row = this.database.db.select().from(providerConfigs)
      .where(eq(providerConfigs.id, providerId)).get();
    if (!row) throw new Error(`Provider not found: ${providerId}`);
    return row;
  }

  exists(providerId: string): boolean {
    return this.database.db.select({ id: providerConfigs.id }).from(providerConfigs)
      .where(eq(providerConfigs.id, providerId)).get() !== undefined;
  }

  find(providerType: ProviderType, preset: ProviderPreset): ProviderConfigRow | undefined {
    const matchingPreset = and(
      eq(providerConfigs.providerType, providerType),
      eq(providerConfigs.providerPreset, preset)
    );
    const legacyPreset = and(
      eq(providerConfigs.providerType, providerType),
      isNull(providerConfigs.providerPreset)
    );
    return this.database.db.select().from(providerConfigs).where(
      preset === DEFAULT_PROVIDER_PRESET[providerType] ? or(matchingPreset, legacyPreset) : matchingPreset
    ).get();
  }

  saveConfiguration(
    candidate: ProviderConfigSummary,
    authStatus: ProviderAuthStatus,
    lastError: string | null,
    credentialConfigured: boolean
  ): ProviderConfigRow {
    const transaction = this.database.sqlite.transaction(() => {
      if (authStatus === "connected") {
        this.database.db.update(providerConfigs).set({ isDefault: 0 }).run();
      }
      const existing = this.database.db.select().from(providerConfigs)
        .where(eq(providerConfigs.id, candidate.id)).get();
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
        isDefault: authStatus === "connected" ? 1 : 0,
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
      return this.require(candidate.id);
    });
    return transaction();
  }

  saveConnectionStatus(
    provider: ProviderConfigSummary,
    authStatus: ProviderAuthStatus,
    lastError: string | null,
    credentialConfigured: boolean
  ): ProviderConfigRow {
    this.database.db.update(providerConfigs).set({
      authStatus,
      lastError,
      credentialConfigured: credentialConfigured ? 1 : 0,
      isDefault: authStatus === "connected" && provider.isDefault ? 1 : 0,
      updatedAt: this.now()
    }).where(eq(providerConfigs.id, provider.id)).run();
    return this.require(provider.id);
  }

  reconcile(row: ProviderConfigRow, vaultCredentialConfigured: boolean): ProviderConfigSummary {
    const summary = reconcileProviderConfig(row, vaultCredentialConfigured);
    if (!providerConfigNeedsReconciliation(row, summary)) return summary;

    this.database.db.update(providerConfigs).set({
      providerPreset: summary.preset,
      baseUrl: summary.baseUrl,
      authStatus: summary.authStatus,
      lastError: summary.lastError,
      credentialConfigured: summary.credentialConfigured ? 1 : 0,
      isDefault: summary.isDefault ? 1 : 0,
      updatedAt: this.now()
    }).where(eq(providerConfigs.id, row.id)).run();
    return toProviderConfigSummary(this.require(row.id));
  }
}
