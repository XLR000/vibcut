import { BrowserWindow, ipcMain } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import type { AgentRunService } from "../services/agent/agentRunService";
import type { SuggestionService } from "../services/suggestionService";
import { assertTrustedSender } from "./trustedSender";

const stateSchema = z.object({
  projectId: z.string().min(1),
  mediaAssetId: z.string().min(1)
});
const startSchema = stateSchema.extend({
  instruction: z.string().trim().min(1).max(1000),
  skillId: z.string().min(1).optional()
});
const permissionDecisionSchema = z.object({
  projectId: z.string().min(1),
  invocationId: z.string().min(1),
  allow: z.boolean()
});
const updateSuggestionSchema = z.object({
  projectId: z.string().min(1),
  suggestionId: z.string().min(1),
  action: z.enum([
    "remove_pause",
    "remove_repetition",
    "remove_filler",
    "remove_phrase"
  ]).optional(),
  selected: z.boolean().optional(),
  status: z.enum(["pending", "accepted", "rejected"]).optional()
});
const deleteSuggestionSchema = z.object({
  projectId: z.string().min(1),
  suggestionId: z.string().min(1)
});

export function registerAgentHandlers(
  agentRunService: AgentRunService,
  suggestionService: SuggestionService
): void {
  ipcMain.handle(IPC_CHANNELS.AGENT_STATE_GET, (event, input: unknown) => {
    assertTrustedSender(event);
    return agentRunService.getState(stateSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.AGENT_RUN_START, (event, input: unknown) => {
    assertTrustedSender(event);
    return agentRunService.start(startSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.AGENT_RUN_CANCEL, (event, runId: unknown) => {
    assertTrustedSender(event);
    return agentRunService.cancel(z.string().min(1).parse(runId));
  });
  ipcMain.handle(IPC_CHANNELS.AGENT_PERMISSION_DECIDE, (event, input: unknown) => {
    assertTrustedSender(event);
    return agentRunService.decidePermission(permissionDecisionSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.SUGGESTION_UPDATE, (event, input: unknown) => {
    assertTrustedSender(event);
    return suggestionService.updateSuggestion(updateSuggestionSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.SUGGESTION_DELETE, (event, input: unknown) => {
    assertTrustedSender(event);
    suggestionService.deleteSuggestion(deleteSuggestionSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.SUGGESTION_ACCEPT_LOW_RISK, (event, input: unknown) => {
    assertTrustedSender(event);
    return suggestionService.acceptLowRisk(stateSchema.parse(input));
  });
  agentRunService.onUpdated((snapshot) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IPC_CHANNELS.AGENT_STATE_UPDATED, snapshot);
    }
  });
}
