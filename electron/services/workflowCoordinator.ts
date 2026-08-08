import type { GetAgentStateInput } from "../../src/shared/agent/types";
import type { TranscriptSummary } from "../../src/shared/transcripts/types";

interface TranscriptEvents {
  listContexts: () => Array<GetAgentStateInput & { transcriptId: string }>;
  onReady: (listener: (transcript: TranscriptSummary) => void) => () => void;
}

interface DefaultAgentRunner {
  ensureDefault: (input: GetAgentStateInput) => unknown;
}

interface DefaultSubtitleTrackRunner {
  ensureDefault: (input: GetAgentStateInput) => unknown;
}

interface WorkflowCoordinatorOptions {
  transcripts: TranscriptEvents;
  agentRuns: DefaultAgentRunner;
  subtitleTracks?: DefaultSubtitleTrackRunner;
  onError?: (error: unknown) => void;
}

export class WorkflowCoordinator {
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly options: WorkflowCoordinatorOptions) {}

  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.options.transcripts.onReady((transcript) => {
      this.ensure({ projectId: transcript.projectId, mediaAssetId: transcript.mediaAssetId });
    });
    this.options.transcripts.listContexts().forEach(({ projectId, mediaAssetId }) => {
      this.ensure({ projectId, mediaAssetId });
    });
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private ensure(input: GetAgentStateInput): void {
    try {
      this.options.subtitleTracks?.ensureDefault(input);
      this.options.agentRuns.ensureDefault(input);
    } catch (error) {
      this.options.onError?.(error);
    }
  }
}
