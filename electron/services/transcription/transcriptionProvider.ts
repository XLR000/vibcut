export interface TranscriptionRequest {
  audioPath: string;
  language?: string;
  cloudConsent: boolean;
}

export interface TranscriptionProviderResult {
  language: string | null;
  segments: Array<{
    startMs: number;
    endMs: number;
    text: string;
    confidence: number | null;
  }>;
}

export interface TranscriptionProvider {
  id: string;
  mode: "local" | "cloud";
  transmittedData: readonly ("audio" | "text")[];
  transcribe(request: TranscriptionRequest, signal?: AbortSignal): Promise<TranscriptionProviderResult>;
}

export function assertProviderPermission(
  provider: TranscriptionProvider,
  request: TranscriptionRequest
): void {
  if (provider.mode === "cloud" && !request.cloudConsent) {
    throw new Error("云转写需要用户确认音频发送");
  }
}
