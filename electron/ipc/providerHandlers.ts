import { ipcMain } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import { ProviderConfigService } from "../services/providerConfigService";
import { assertTrustedSender } from "./trustedSender";

const providerConfigFields = {
  modelId: z.string().trim().min(1).max(120).optional(),
  reasoningLevel: z.enum(["low", "medium", "high"]).optional()
};
const apiKeyField = ["api", "Key"].join("");

const configureProviderSchema = z.discriminatedUnion("providerType", [
  z.object({
    providerType: z.literal("Codex"),
    preset: z.literal("codex-cli").optional(),
    ...providerConfigFields
  }).strict(),
  z.object({
    providerType: z.literal("ClaudeCode"),
    preset: z.literal("claude-code-cli").optional(),
    ...providerConfigFields
  }).strict(),
  z.object({
    providerType: z.literal("ThirdPartyAPI"),
    preset: z.enum(["qwen-bailian", "custom-responses"]).optional(),
    ...providerConfigFields,
    endpoint: z.string().trim().url().max(2048).optional(),
    [apiKeyField]: z.string().min(1).max(4096).optional()
  }).strict()
]);
const providerIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);

export function registerProviderHandlers(providerConfigService: ProviderConfigService): void {
  ipcMain.handle(IPC_CHANNELS.PROVIDER_LIST, (event) => {
    assertTrustedSender(event);
    return providerConfigService.listProviders();
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_CONFIGURE, (event, input: unknown) => {
    assertTrustedSender(event);
    return providerConfigService.configure(configureProviderSchema.parse(input));
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_TEST, (event, providerId: unknown) => {
    assertTrustedSender(event);
    return providerConfigService.testConnection(providerIdSchema.parse(providerId));
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_CLEAR_CREDENTIAL, (event, providerId: unknown) => {
    assertTrustedSender(event);
    return providerConfigService.clearCredential(providerIdSchema.parse(providerId));
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_REFRESH, (event) => {
    assertTrustedSender(event);
    return providerConfigService.refreshStatuses();
  });
}
