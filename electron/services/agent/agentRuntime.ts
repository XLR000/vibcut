import {
  isProviderPresetForType,
  type ProviderConfigSummary
} from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import {
  analyzeTalkingHead,
  type TalkingHeadDetection
} from "../skills/builtinTalkingHeadSkill";
import type { AgentProviderAdapter } from "./providerAdapterContract";

export interface AgentRuntimeResult {
  detections: TalkingHeadDetection[];
  providerType: ProviderConfigSummary["providerType"] | null;
}

export class AgentRuntime {
  constructor(private readonly adapters: AgentProviderAdapter[]) {}

  async analyze(input: {
    transcript: TranscriptSummary;
    instruction: string;
    cloudAiEnabled: boolean;
    skillRules?: string;
    provider: ProviderConfigSummary | null;
    signal?: AbortSignal;
  }): Promise<AgentRuntimeResult> {
    assertNotAborted(input.signal);
    const localDetections = analyzeTalkingHead({
      segments: input.transcript.segments,
      instruction: input.instruction
    });
    if (!input.cloudAiEnabled) {
      return { detections: localDetections, providerType: null };
    }
    if (!input.provider || input.provider.authStatus !== "connected") {
      return { detections: localDetections, providerType: null };
    }
    if (!isProviderPresetForType(input.provider.providerType, input.provider.preset)) {
      throw new Error("Provider configuration is unavailable");
    }

    const adapter = this.adapters.find(
      (candidate) => candidate.providerType === input.provider?.providerType
    );
    if (!adapter) {
      throw new Error(`${input.provider.displayName} Agent 适配器不可用`);
    }
    const detections = await adapter.analyze({
      transcript: input.transcript,
      instruction: userInstruction(input.instruction, input.skillRules),
      skillRules: input.skillRules ?? "",
      provider: input.provider,
      localDetections,
      signal: input.signal
    });
    assertNotAborted(input.signal);
    return { detections, providerType: input.provider.providerType };
  }
}

function userInstruction(instruction: string, skillRules?: string): string {
  if (!skillRules) return instruction;
  const suffix = `\n\n以下是本次选用的 Skill 规则：\n${skillRules}`;
  return instruction.endsWith(suffix) ? instruction.slice(0, -suffix.length) : instruction;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error("Agent 分析已取消");
}
