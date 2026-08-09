import {
  isProviderPresetForType,
  type ProviderConfigSummary,
  type ProviderType,
  type ProviderTypePreset
} from "../../../src/shared/providers/types";
import type { TranscriptSummary } from "../../../src/shared/transcripts/types";
import type { TalkingHeadDetection } from "../skills/builtinTalkingHeadSkill";
import type { ProviderCommandRunner } from "../providers/providerCommandRunner";
import type { ResponsesClient } from "../providers/responsesClient";
import { ClaudeCodeProviderAdapter } from "./claudeCodeProviderAdapter";
import { CodexProviderAdapter } from "./codexProviderAdapter";
import { mergeModelDetections, parseModelDetections } from "./modelDetectionParser";
import { sanitizeOutboundContext } from "./outboundContextSanitizer";
import {
  ResponsesProviderAdapter,
  type ProviderCredentialResolver
} from "./responsesProviderAdapter";

export const MODEL_DETECTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["detections"],
  properties: {
    detections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["startMs", "endMs", "action", "reason", "riskLevel"],
        properties: {
          startMs: { type: "integer", minimum: 0 },
          endMs: { type: "integer", minimum: 0 },
          action: {
            type: "string",
            enum: ["remove_pause", "remove_repetition", "remove_filler", "remove_phrase"]
          },
          reason: { type: "string", minLength: 1 },
          riskLevel: { type: "string", enum: ["low", "medium", "high"] }
        }
      }
    }
  }
} as const;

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

export interface CreateProviderAdaptersOptions {
  resolveCredential: ProviderCredentialResolver;
  commandRunner?: ProviderCommandRunner;
  responsesClient?: Pick<ResponsesClient, "create">;
  createTemporaryDirectory?: () => Promise<string>;
}

export function createProviderAdapters(
  options: CreateProviderAdaptersOptions
): AgentProviderAdapter[] {
  const cliOptions = {
    runCommand: options.commandRunner,
    createTemporaryDirectory: options.createTemporaryDirectory
  };
  return [
    new CodexProviderAdapter(cliOptions),
    new ClaudeCodeProviderAdapter(cliOptions),
    new ResponsesProviderAdapter({
      responsesClient: options.responsesClient,
      resolveCredential: options.resolveCredential
    })
  ];
}

export function buildModelAnalysisPrompt(
  input: AgentProviderInput,
  privateValues: readonly string[] = []
): string {
  const context = sanitizeOutboundContext({
    instruction: input.instruction,
    skillRules: input.skillRules,
    transcript: input.transcript.segments
  }, privateValues);
  return JSON.stringify({
    task: "Analyze the timestamped transcript and return only strict JSON edit suggestions.",
    constraints: [
      "Return exactly one JSON object matching outputSchema.",
      "Do not use tools, read files, execute commands, or modify media.",
      "Use only the supplied instruction, Skill rules, and timestamped transcript.",
      "Do not include markdown, commentary, or fields outside outputSchema."
    ],
    outputSchema: MODEL_DETECTION_SCHEMA,
    input: {
      instruction: context.instruction,
      skillRules: context.skillRules,
      transcript: context.transcript
    }
  });
}

export function parseAndMergeModelResponse(
  response: string,
  input: AgentProviderInput
): TalkingHeadDetection[] {
  return mergeModelDetections(
    input.localDetections,
    parseModelDetections(response, input.transcript)
  );
}

export function assertProviderType(
  provider: ProviderConfigSummary,
  expected: ProviderType
): asserts provider is ProviderConfigSummary & ProviderTypePreset {
  if (
    provider.providerType !== expected
    || provider.authStatus !== "connected"
    || !isProviderPresetForType(provider.providerType, provider.preset)
  ) {
    throw new Error("Provider configuration is unavailable");
  }
}

export function assertAgentNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error("Agent 分析已取消");
}
