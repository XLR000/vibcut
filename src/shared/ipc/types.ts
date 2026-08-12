import type {
  CreateProjectInput,
  DeleteProjectInput,
  ProjectSummary,
  UpdateProjectSettingsInput
} from "../projects/types";
import type {
  ImportMediaInput,
  MediaAssetSummary,
  MediaTaskSummary,
  PrepareMediaInput,
  RemoveMediaAssetInput,
  SelectImportFilesResult
} from "../media/types";
import type { ConfigureProviderInput, ProviderConfigSummary } from "../providers/types";
import type {
  CreateTranscriptFromSubtitleInput,
  GetTranscriptInput,
  TranscriptSegmentSummary,
  TranscriptSummary,
  TranscriptionTaskSummary,
  StartTranscriptionInput,
  UpdateTranscriptSegmentInput
} from "../transcripts/types";
import type {
  AgentStateSnapshot,
  AcceptLowRiskInput,
  ClipSuggestionSummary,
  DeleteSuggestionInput,
  GetAgentStateInput,
  StartAgentRunInput,
  UpdateSuggestionInput
} from "../agent/types";
import type {
  AdjustClipBoundaryInput,
  ApplySuggestionsInput,
  DeleteTimelineClipInput,
  GetTimelineInput,
  TimelineHistoryInput,
  TimelineSummary
} from "../timeline/types";
import type {
  GetSubtitleTrackInput,
  SubtitleTrackSummary,
  UpdateSubtitleCueInput,
  UpdateSubtitleTrackInput
} from "../subtitles/types";
import type {
  CropSettingsSummary,
  GetCropSettingsInput,
  UpdateCropSettingsInput
} from "../aspect/types";
import type {
  DecideSkillPermissionInput,
  ImportSkillInput,
  InstalledSkillSummary,
  SkillDetail,
  UpdateSkillInput
} from "../skills/types";
import type {
  ExportJobActionInput,
  ExportJobSummary,
  ListExportJobsInput,
  SelectExportPathInput,
  SelectExportPathResult,
  StartExportInput
} from "../export/types";

export interface AppStatus {
  name: string;
  version: string;
  platform: NodeJS.Platform;
}

export interface ProjectApi {
  create: (input?: CreateProjectInput) => Promise<ProjectSummary>;
  open: (projectId: string) => Promise<ProjectSummary>;
  listRecent: () => Promise<ProjectSummary[]>;
  removeRecent: (projectId: string) => Promise<void>;
  delete: (input: DeleteProjectInput) => Promise<void>;
  updateSettings: (input: UpdateProjectSettingsInput) => Promise<ProjectSummary>;
}

export interface MediaApi {
  selectImportFiles: () => Promise<SelectImportFilesResult>;
  importFiles: (input: ImportMediaInput) => Promise<MediaAssetSummary[]>;
  listProjectAssets: (projectId: string) => Promise<MediaAssetSummary[]>;
  removeAsset: (input: RemoveMediaAssetInput) => Promise<void>;
}

export interface MediaTaskApi {
  start: (input: PrepareMediaInput) => Promise<MediaTaskSummary>;
  cancel: (taskId: string) => Promise<MediaTaskSummary>;
  list: (projectId: string) => Promise<MediaTaskSummary[]>;
  onUpdated: (callback: (task: MediaTaskSummary) => void) => () => void;
}

export interface ProviderApi {
  list: () => Promise<ProviderConfigSummary[]>;
  configure: (input: ConfigureProviderInput) => Promise<ProviderConfigSummary>;
  testConnection: (providerId: string) => Promise<ProviderConfigSummary>;
  clearCredential: (providerId: string) => Promise<ProviderConfigSummary>;
  refreshStatuses: () => Promise<ProviderConfigSummary[]>;
}

export interface TranscriptApi {
  get: (input: GetTranscriptInput) => Promise<TranscriptSummary | null>;
  createFromSubtitle: (input: CreateTranscriptFromSubtitleInput) => Promise<TranscriptSummary>;
  updateSegment: (input: UpdateTranscriptSegmentInput) => Promise<TranscriptSegmentSummary>;
  start: (input: StartTranscriptionInput) => Promise<TranscriptionTaskSummary>;
  cancel: (taskId: string) => Promise<TranscriptionTaskSummary>;
  listTasks: (projectId: string) => Promise<TranscriptionTaskSummary[]>;
  onTaskUpdated: (callback: (task: TranscriptionTaskSummary) => void) => () => void;
}

export interface AgentApi {
  getState: (input: GetAgentStateInput) => Promise<AgentStateSnapshot>;
  start: (input: StartAgentRunInput) => Promise<AgentStateSnapshot>;
  cancel: (runId: string) => Promise<AgentStateSnapshot>;
  decidePermission: (input: DecideSkillPermissionInput) => Promise<AgentStateSnapshot>;
  updateSuggestion: (input: UpdateSuggestionInput) => Promise<ClipSuggestionSummary>;
  deleteSuggestion: (input: DeleteSuggestionInput) => Promise<void>;
  acceptLowRisk: (input: AcceptLowRiskInput) => Promise<ClipSuggestionSummary[]>;
  onUpdated: (callback: (snapshot: AgentStateSnapshot) => void) => () => void;
}

export interface TimelineApi {
  getState: (input: GetTimelineInput) => Promise<TimelineSummary | null>;
  apply: (input: ApplySuggestionsInput) => Promise<TimelineSummary>;
  cancelApply: (input: GetTimelineInput) => Promise<boolean>;
  adjustBoundary: (input: AdjustClipBoundaryInput) => Promise<TimelineSummary>;
  deleteClip: (input: DeleteTimelineClipInput) => Promise<TimelineSummary>;
  undo: (input: TimelineHistoryInput) => Promise<TimelineSummary>;
  redo: (input: TimelineHistoryInput) => Promise<TimelineSummary>;
}

export interface SubtitleTrackApi {
  getState: (input: GetSubtitleTrackInput) => Promise<SubtitleTrackSummary | null>;
  updateTrack: (input: UpdateSubtitleTrackInput) => Promise<SubtitleTrackSummary>;
  updateCue: (input: UpdateSubtitleCueInput) => Promise<SubtitleTrackSummary>;
}

export interface CropSettingsApi {
  getState: (input: GetCropSettingsInput) => Promise<CropSettingsSummary>;
  update: (input: UpdateCropSettingsInput) => Promise<CropSettingsSummary>;
}

export interface SkillApi {
  list: () => Promise<InstalledSkillSummary[]>;
  import: (input: ImportSkillInput) => Promise<InstalledSkillSummary | null>;
  getDetail: (skillId: string) => Promise<SkillDetail>;
  update: (input: UpdateSkillInput) => Promise<InstalledSkillSummary>;
  uninstall: (skillId: string) => Promise<void>;
}

export interface ExportApi {
  selectPath: (input?: SelectExportPathInput) => Promise<SelectExportPathResult>;
  start: (input: StartExportInput) => Promise<ExportJobSummary>;
  list: (input: ListExportJobsInput) => Promise<ExportJobSummary[]>;
  cancel: (input: ExportJobActionInput) => Promise<ExportJobSummary>;
  retry: (input: ExportJobActionInput) => Promise<ExportJobSummary>;
  openLocation: (input: ExportJobActionInput) => Promise<void>;
  onUpdated: (callback: (job: ExportJobSummary) => void) => () => void;
}

export interface VibCutApi {
  getAppStatus: () => Promise<AppStatus>;
  projects: ProjectApi;
  media: MediaApi;
  mediaTasks: MediaTaskApi;
  transcripts: TranscriptApi;
  agent?: AgentApi;
  timeline?: TimelineApi;
  subtitleTracks?: SubtitleTrackApi;
  cropSettings?: CropSettingsApi;
  exports?: ExportApi;
  skills?: SkillApi;
  providers: ProviderApi;
}
