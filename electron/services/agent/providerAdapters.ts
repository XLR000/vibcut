import type { ProviderType } from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { TalkingHeadDetection } from "../skills/builtinTalkingHeadSkill";

export interface AgentProviderInput {
  transcript: TranscriptSummary;
  instruction: string;
  localDetections: TalkingHeadDetection[];
  signal?: AbortSignal;
}

export interface AgentProviderAdapter {
  providerType: ProviderType;
  analyze: (input: AgentProviderInput) => Promise<TalkingHeadDetection[]>;
}

export function createPlaceholderProviderAdapters(): AgentProviderAdapter[] {
  return ["Codex", "ClaudeCode", "ThirdPartyAPI"].map((providerType) => ({
    providerType: providerType as ProviderType,
    async analyze() {
      throw new Error(`${getProviderLabel(providerType as ProviderType)} Agent 尚未连接，请检查配置后重试`);
    }
  }));
}

function getProviderLabel(providerType: ProviderType): string {
  if (providerType === "ClaudeCode") return "Claude Code";
  if (providerType === "ThirdPartyAPI") return "第三方 API";
  return "Codex";
}
