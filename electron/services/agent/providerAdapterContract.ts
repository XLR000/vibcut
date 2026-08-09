import type { ProviderConfigSummary, ProviderType } from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { TalkingHeadDetection } from "../skills/builtinTalkingHeadSkill";

export interface AgentProviderInput {
  transcript: TranscriptSummary;
  instruction: string;
  skillRules: string;
  provider: ProviderConfigSummary;
  localDetections: TalkingHeadDetection[];
  signal?: AbortSignal;
}

export interface AgentProviderAdapter {
  providerType: ProviderType;
  analyze: (input: AgentProviderInput) => Promise<TalkingHeadDetection[]>;
}
