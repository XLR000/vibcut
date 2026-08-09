import type { TalkingHeadDetection } from "../skills/builtinTalkingHeadSkill";
import { ResponsesClient, type ResponsesRequest } from "../providers/responsesClient";
import { mergeModelDetections, parseModelDetections } from "./modelDetectionParser";
import { OutboundContextPrivacyError } from "./outboundContextSanitizer";
import {
  assertAgentNotAborted,
  assertProviderType,
  buildModelAnalysisPrompt
} from "./providerAdapterSupport";
import type { AgentProviderAdapter, AgentProviderInput } from "./providerAdapterContract";

export type ProviderCredentialResolver = (providerId: string) => Promise<string | null>;

export class ResponsesProviderAdapter implements AgentProviderAdapter {
  readonly providerType = "ThirdPartyAPI" as const;
  private readonly responsesClient: Pick<ResponsesClient, "create">;
  private readonly resolveCredential: ProviderCredentialResolver;

  constructor(options: {
    responsesClient?: Pick<ResponsesClient, "create">;
    resolveCredential: ProviderCredentialResolver;
  }) {
    this.responsesClient = options.responsesClient ?? new ResponsesClient();
    this.resolveCredential = options.resolveCredential;
  }

  async analyze(input: AgentProviderInput): Promise<TalkingHeadDetection[]> {
    assertAgentNotAborted(input.signal);
    assertProviderType(input.provider, this.providerType);
    const { baseUrl, modelId, reasoningLevel, credentialConfigured, id } = input.provider;
    if (!baseUrl || !modelId || !credentialConfigured) {
      throw new Error("Responses Agent 配置不可用");
    }
    let credential: string;
    let response: string;
    try {
      const resolvedCredential = await this.resolveCredential(id);
      if (!resolvedCredential) throw new Error("Missing provider credential");
      credential = resolvedCredential;
      assertAgentNotAborted(input.signal);
      const prompt = buildModelAnalysisPrompt(input, [credential]);
      response = await this.responsesClient.create(responsesRequest(
        baseUrl,
        modelId,
        prompt,
        reasoningLevel,
        credential
      ), input.signal);
    } catch (reason) {
      if (reason instanceof OutboundContextPrivacyError) throw reason;
      assertAgentNotAborted(input.signal);
      throw new Error("Responses Agent 分析失败");
    }

    assertAgentNotAborted(input.signal);
    const merged = mergeModelDetections(
      input.localDetections,
      parseModelDetections(response, input.transcript)
    );
    return merged.map((detection) => redactCredential(detection, credential));
  }
}

function responsesRequest(
  baseUrl: string,
  model: string,
  input: string,
  reasoningEffort: string | null,
  apiKey: string
): ResponsesRequest {
  return { baseUrl, model, input, reasoningEffort, apiKey };
}

function redactCredential(
  detection: TalkingHeadDetection,
  credential: string
): TalkingHeadDetection {
  return {
    ...detection,
    text: redactText(detection.text, credential),
    reason: redactText(detection.reason, credential),
    metadata: Object.fromEntries(Object.entries(detection.metadata).map(([key, value]) => [
      key,
      typeof value === "string" ? redactText(value, credential) : value
    ]))
  };
}

function redactText(value: string, credential: string): string {
  return value.replaceAll(credential, "[redacted]");
}
