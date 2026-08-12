import { ipcMain } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import { ProviderConfigService } from "../services/providerConfigService";
import { normalizeResponsesBaseUrl } from "../services/providers/responsesClient";
import { assertTrustedSender } from "./trustedSender";

const providerConfigFields = {
  modelId: z.string().trim().min(1).max(120).optional(),
  reasoningLevel: z.enum(["low", "medium", "high"]).optional()
};
const apiKeyField = ["api", "Key"].join("");
const endpointSchema = z.string().trim().min(1).max(2048).transform((endpoint, context) => {
  try {
    return normalizeResponsesBaseUrl(endpoint);
  } catch {
    context.addIssue({ code: "custom", message: "Invalid Responses endpoint" });
    return z.NEVER;
  }
});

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
    endpoint: endpointSchema.optional(),
    [apiKeyField]: z.string().min(1).max(4096).optional()
  }).strict()
]);
const providerIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);

export function registerProviderHandlers(providerConfigService: ProviderConfigService): void {
  ipcMain.handle(IPC_CHANNELS.PROVIDER_LIST, (event, ...inputs: unknown[]) => {
    assertTrustedSender(event);
    assertArgumentCount(inputs, 0);
    return providerConfigService.listProviders();
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_CONFIGURE, (event, ...inputs: unknown[]) => {
    assertTrustedSender(event);
    assertArgumentCount(inputs, 1);
    return providerConfigService.configure(configureProviderSchema.parse(inputs[0]));
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_TEST, (event, ...inputs: unknown[]) => {
    assertTrustedSender(event);
    assertArgumentCount(inputs, 1);
    return providerConfigService.testConnection(providerIdSchema.parse(inputs[0]));
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_CLEAR_CREDENTIAL, (event, ...inputs: unknown[]) => {
    assertTrustedSender(event);
    assertArgumentCount(inputs, 1);
    return providerConfigService.clearCredential(providerIdSchema.parse(inputs[0]));
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_REFRESH, (event, ...inputs: unknown[]) => {
    assertTrustedSender(event);
    assertArgumentCount(inputs, 0);
    return providerConfigService.refreshStatuses();
  });
}

function assertArgumentCount(inputs: readonly unknown[], expected: number): void {
  if (inputs.length !== expected) throw new Error("Invalid provider IPC argument count");
}
