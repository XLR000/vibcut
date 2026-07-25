import {
  assertProviderPermission,
  type TranscriptionProvider,
  type TranscriptionProviderResult,
  type TranscriptionRequest
} from "./transcriptionProvider";

type CloudTranscribe = (
  request: TranscriptionRequest,
  signal?: AbortSignal
) => Promise<TranscriptionProviderResult>;

export class CloudTranscriptionProvider implements TranscriptionProvider {
  readonly mode = "cloud" as const;
  readonly transmittedData = ["audio"] as const;

  constructor(readonly id: string, private readonly execute: CloudTranscribe) {}

  async transcribe(
    request: TranscriptionRequest,
    signal?: AbortSignal
  ): Promise<TranscriptionProviderResult> {
    assertProviderPermission(this, request);
    return this.execute(request, signal);
  }
}
