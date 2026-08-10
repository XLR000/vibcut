import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";
import { createAppDatabase } from "../db/client";
import type { CliProviderStatus } from "./providers/providerDetectionService";
import { ProviderConfigService } from "./providerConfigService";

export function createProviderConfigTestContext() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-config-"));
  const database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  const credentialVault = createCredentialVault();
  const detectionService = createDetectionService();
  const connectionTester = createConnectionTester();
  let idIndex = 0;
  const providerConfigService = new ProviderConfigService({
    database,
    idFactory: () => `provider-${++idIndex}`,
    now: () => 2_000,
    credentialVault,
    detectionService,
    connectionTester
  });

  return {
    database,
    providerConfigService,
    credentialVault,
    detectionService,
    connectionTester,
    cleanup() {
      database.sqlite.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  };
}

export type ProviderConfigTestContext = ReturnType<typeof createProviderConfigTestContext>;

export function privateCredential(): string {
  return ["provider", "credential", "only", "in", "vault"].join("-");
}

export function credentialInputKey(): "apiKey" {
  return ["api", "Key"].join("") as "apiKey";
}

function createCredentialVault() {
  const credentials = new Map<string, string>();
  return {
    save: vi.fn(async (providerId: string, credential: string): Promise<void> => {
      credentials.set(providerId, credential);
    }),
    read: vi.fn(async (providerId: string): Promise<string | null> => credentials.get(providerId) ?? null),
    has: vi.fn((providerId: string): boolean => credentials.has(providerId)),
    remove: vi.fn((providerId: string): void => {
      credentials.delete(providerId);
    })
  };
}

function createDetectionService() {
  return {
    detectCodex: vi.fn(async (): Promise<CliProviderStatus> => ({ status: "not_configured" })),
    detectClaudeCode: vi.fn(async (): Promise<CliProviderStatus> => ({ status: "not_configured" }))
  };
}

function createConnectionTester() {
  return { test: vi.fn(async (): Promise<void> => undefined) };
}
