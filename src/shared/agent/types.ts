import type { ProviderType } from "../providers/types";
import type { SkillInvocationSummary } from "../skills/types";

export type AgentRunStatus =
  | "queued"
  | "running"
  | "awaiting_permission"
  | "succeeded"
  | "failed"
  | "cancelled";

export type AgentStepKey =
  | "transcript"
  | "analysis"
  | "skill"
  | "suggestions";

export type AgentStepStatus = Exclude<AgentRunStatus, "awaiting_permission">;

export type AnalysisKind = "pause" | "repetition" | "filler" | "redundancy";
export type SuggestionRiskLevel = "low" | "medium" | "high";
export type SuggestionStatus = "pending" | "accepted" | "rejected";
export type SuggestionAction =
  | "remove_pause"
  | "remove_repetition"
  | "remove_filler"
  | "remove_phrase";

export interface AgentRunStepSummary {
  id: string;
  runId: string;
  key: AgentStepKey;
  label: string;
  status: AgentStepStatus;
  message: string;
  position: number;
  startedAt: number | null;
  endedAt: number | null;
}

export interface AgentRunSummary {
  id: string;
  projectId: string;
  mediaAssetId: string;
  transcriptId: string;
  instruction: string;
  providerType: ProviderType | null;
  skillName: string;
  status: AgentRunStatus;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  steps: AgentRunStepSummary[];
}

export interface ClipSuggestionSummary {
  id: string;
  projectId: string;
  mediaAssetId: string;
  analysisResultId: string | null;
  startMs: number;
  endMs: number;
  originalText: string;
  action: SuggestionAction;
  reason: string;
  riskLevel: SuggestionRiskLevel;
  selected: boolean;
  status: SuggestionStatus;
  createdAt: number;
  updatedAt: number;
}

export interface AgentStateSnapshot {
  projectId: string;
  mediaAssetId: string;
  run: AgentRunSummary | null;
  suggestions: ClipSuggestionSummary[];
  permissionRequest?: SkillInvocationSummary | null;
}

export interface GetAgentStateInput {
  projectId: string;
  mediaAssetId: string;
}

export interface StartAgentRunInput extends GetAgentStateInput {
  instruction: string;
  skillId?: string;
}

export interface UpdateSuggestionInput {
  projectId: string;
  suggestionId: string;
  action?: SuggestionAction;
  selected?: boolean;
  status?: SuggestionStatus;
}

export interface DeleteSuggestionInput {
  projectId: string;
  suggestionId: string;
}

export interface AcceptLowRiskInput extends GetAgentStateInput {}
