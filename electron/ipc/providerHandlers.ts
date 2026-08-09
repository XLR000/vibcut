import { ipcMain } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import { ProviderConfigService } from "../services/providerConfigService";

const saveProviderSchema = z.object({
  providerType: z.enum(["Codex", "ClaudeCode", "ThirdPartyAPI"]),
  preset: z.enum(["codex-cli", "claude-code-cli", "qwen-bailian", "custom-responses"]).optional(),
  modelId: z.string().max(120).optional(),
  reasoningLevel: z.string().max(40).optional()
});

export function registerProviderHandlers(providerConfigService: ProviderConfigService): void {
  ipcMain.handle(IPC_CHANNELS.PROVIDER_LIST, () => providerConfigService.listProviders());

  ipcMain.handle(IPC_CHANNELS.PROVIDER_SAVE_DEFAULT, (_event, input: unknown) =>
    providerConfigService.saveDefaultProvider(saveProviderSchema.parse(input))
  );
}
