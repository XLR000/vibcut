import { ipcMain } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import { ProviderConfigService } from "../services/providerConfigService";

const providerConfigFields = {
  modelId: z.string().max(120).optional(),
  reasoningLevel: z.string().max(40).optional()
};

const saveProviderSchema = z.discriminatedUnion("providerType", [
  z.object({
    providerType: z.literal("Codex"),
    preset: z.literal("codex-cli").optional(),
    ...providerConfigFields
  }),
  z.object({
    providerType: z.literal("ClaudeCode"),
    preset: z.literal("claude-code-cli").optional(),
    ...providerConfigFields
  }),
  z.object({
    providerType: z.literal("ThirdPartyAPI"),
    preset: z.enum(["qwen-bailian", "custom-responses"]).optional(),
    ...providerConfigFields
  })
]);

export function registerProviderHandlers(providerConfigService: ProviderConfigService): void {
  ipcMain.handle(IPC_CHANNELS.PROVIDER_LIST, () => providerConfigService.listProviders());

  ipcMain.handle(IPC_CHANNELS.PROVIDER_SAVE_DEFAULT, (_event, input: unknown) =>
    providerConfigService.saveDefaultProvider(saveProviderSchema.parse(input))
  );
}
