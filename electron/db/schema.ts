import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  projectPath: text("project_path").notNull(),
  settingsJson: text("settings_json").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  deletedAt: integer("deleted_at")
});

export const recentProjects = sqliteTable("recent_projects", {
  projectId: text("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  lastOpenedAt: integer("last_opened_at").notNull(),
  hiddenAt: integer("hidden_at")
});

export const mediaAssets = sqliteTable("media_assets", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  sourcePath: text("source_path").notNull(),
  workingCopyPath: text("working_copy_path").notNull(),
  fileName: text("file_name").notNull(),
  fileType: text("file_type", { enum: ["video", "subtitle"] }).notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  durationMs: integer("duration_ms"),
  resolutionJson: text("resolution_json"),
  createdAt: integer("created_at").notNull()
});

export const providerConfigs = sqliteTable("provider_configs", {
  id: text("id").primaryKey(),
  providerType: text("provider_type", {
    enum: ["Codex", "ClaudeCode", "ThirdPartyAPI"]
  }).notNull(),
  displayName: text("display_name").notNull(),
  authStatus: text("auth_status", {
    enum: ["not_configured", "connecting", "connected", "error", "unavailable"]
  }).notNull(),
  modelId: text("model_id"),
  reasoningLevel: text("reasoning_level"),
  providerPreset: text("provider_preset", {
    enum: ["codex-cli", "claude-code-cli", "qwen-bailian", "custom-responses"]
  }),
  baseUrl: text("base_url"),
  lastError: text("last_error"),
  credentialConfigured: integer("credential_configured").notNull().default(0),
  isDefault: integer("is_default").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const mediaTasks = sqliteTable("media_tasks", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  taskType: text("task_type", {
    enum: ["prepare-preview", "transcription"]
  }).notNull(),
  providerId: text("provider_id"),
  status: text("status", {
    enum: ["queued", "running", "succeeded", "failed", "cancelled"]
  }).notNull(),
  progress: integer("progress").notNull(),
  message: text("message").notNull(),
  errorMessage: text("error_message"),
  resultId: text("result_id"),
  resultPath: text("result_path"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const transcripts = sqliteTable("transcripts", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  sourceAssetId: text("source_asset_id").references(() => mediaAssets.id, { onDelete: "set null" }),
  language: text("language"),
  confidence: integer("confidence"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const transcriptSegments = sqliteTable("transcript_segments", {
  id: text("id").primaryKey(),
  transcriptId: text("transcript_id").notNull().references(() => transcripts.id, { onDelete: "cascade" }),
  startMs: integer("start_ms").notNull(),
  endMs: integer("end_ms").notNull(),
  text: text("text").notNull(),
  confidence: integer("confidence"),
  position: integer("position").notNull()
});

export const subtitleTracks = sqliteTable("subtitle_tracks", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  transcriptId: text("transcript_id").notNull().references(() => transcripts.id, { onDelete: "cascade" }),
  enabled: integer("enabled").notNull(),
  style: text("style", { enum: ["basic"] }).notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const subtitleCues = sqliteTable("subtitle_cues", {
  id: text("id").primaryKey(),
  trackId: text("track_id").notNull().references(() => subtitleTracks.id, { onDelete: "cascade" }),
  transcriptSegmentId: text("transcript_segment_id").notNull().references(() => transcriptSegments.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  originalText: text("original_text").notNull(),
  hidden: integer("hidden").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const cropSettings = sqliteTable("crop_settings", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  aspectRatio: text("aspect_ratio", { enum: ["16:9", "9:16", "1:1"] }).notNull(),
  cropX: integer("crop_x").notNull(),
  cropY: integer("crop_y").notNull(),
  cropScale: integer("crop_scale").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const skillPackages = sqliteTable("skill_packages", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  version: text("version"),
  sourceType: text("source_type", { enum: ["directory", "archive"] }).notNull(),
  installPath: text("install_path").notNull(),
  manifestJson: text("manifest_json").notNull(),
  permissionsJson: text("permissions_json").notNull(),
  blockedActionsJson: text("blocked_actions_json").notNull(),
  fileTreeJson: text("file_tree_json").notNull(),
  enabled: integer("enabled").notNull(),
  hasScripts: integer("has_scripts").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  deletedAt: integer("deleted_at")
});

export const agentRuns = sqliteTable("agent_runs", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  transcriptId: text("transcript_id").notNull().references(() => transcripts.id, { onDelete: "cascade" }),
  instruction: text("instruction").notNull(),
  providerType: text("provider_type", {
    enum: ["Codex", "ClaudeCode", "ThirdPartyAPI"]
  }),
  skillName: text("skill_name").notNull(),
  status: text("status", {
    enum: ["queued", "running", "awaiting_permission", "succeeded", "failed", "cancelled"]
  }).notNull(),
  errorMessage: text("error_message"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  completedAt: integer("completed_at")
});

export const agentRunSteps = sqliteTable("agent_run_steps", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull().references(() => agentRuns.id, { onDelete: "cascade" }),
  key: text("step_key", {
    enum: ["transcript", "analysis", "skill", "suggestions"]
  }).notNull(),
  label: text("label").notNull(),
  status: text("status", {
    enum: ["queued", "running", "succeeded", "failed", "cancelled"]
  }).notNull(),
  message: text("message").notNull(),
  position: integer("position").notNull(),
  startedAt: integer("started_at"),
  endedAt: integer("ended_at"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const skillInvocations = sqliteTable("skill_invocations", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull().references(() => agentRuns.id, { onDelete: "cascade" }),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  skillPackageId: text("skill_package_id").references(() => skillPackages.id, { onDelete: "set null" }),
  skillName: text("skill_name").notNull(),
  skillContent: text("skill_content").notNull(),
  triggerType: text("trigger_type", { enum: ["explicit", "automatic", "builtin"] }).notNull(),
  status: text("status", {
    enum: ["awaiting_permission", "running", "succeeded", "denied", "blocked", "failed", "cancelled"]
  }).notNull(),
  permissionsJson: text("permissions_json").notNull(),
  blockedActionsJson: text("blocked_actions_json").notNull(),
  permissionGranted: integer("permission_granted"),
  scriptOutputJson: text("script_output_json"),
  scriptError: text("script_error"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  endedAt: integer("ended_at")
});

export const analysisResults = sqliteTable("analysis_results", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  transcriptId: text("transcript_id").notNull().references(() => transcripts.id, { onDelete: "cascade" }),
  kind: text("kind", {
    enum: ["pause", "repetition", "filler", "redundancy"]
  }).notNull(),
  startMs: integer("start_ms").notNull(),
  endMs: integer("end_ms").notNull(),
  text: text("text").notNull(),
  confidence: integer("confidence"),
  metadataJson: text("metadata_json").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const clipSuggestions = sqliteTable("clip_suggestions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  analysisResultId: text("analysis_result_id").references(() => analysisResults.id, { onDelete: "set null" }),
  startMs: integer("start_ms").notNull(),
  endMs: integer("end_ms").notNull(),
  originalText: text("original_text").notNull(),
  action: text("action", {
    enum: ["remove_pause", "remove_repetition", "remove_filler", "remove_phrase"]
  }).notNull(),
  reason: text("reason").notNull(),
  riskLevel: text("risk_level", { enum: ["low", "medium", "high"] }).notNull(),
  selected: integer("selected").notNull(),
  status: text("status", { enum: ["pending", "accepted", "rejected"] }).notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const timelines = sqliteTable("timelines", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  sourceDurationMs: integer("source_duration_ms").notNull(),
  currentVersionId: text("current_version_id"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const timelineClips = sqliteTable("timeline_clips", {
  id: text("id").primaryKey(),
  timelineId: text("timeline_id").notNull().references(() => timelines.id, { onDelete: "cascade" }),
  sourceAssetId: text("source_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  sourceStartMs: integer("source_start_ms").notNull(),
  sourceEndMs: integer("source_end_ms").notNull(),
  outputStartMs: integer("output_start_ms").notNull(),
  outputEndMs: integer("output_end_ms").notNull(),
  position: integer("position").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const editVersions = sqliteTable("edit_versions", {
  id: text("id").primaryKey(),
  timelineId: text("timeline_id").notNull().references(() => timelines.id, { onDelete: "cascade" }),
  sequence: integer("sequence").notNull(),
  operation: text("operation", {
    enum: ["initial_state", "apply_suggestions", "adjust_boundary", "delete_clip"]
  }).notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const exportJobs = sqliteTable("export_jobs", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: "cascade" }),
  timelineId: text("timeline_id").notNull().references(() => timelines.id, { onDelete: "cascade" }),
  status: text("status", {
    enum: ["queued", "running", "succeeded", "failed", "cancelled"]
  }).notNull(),
  resolution: text("resolution", {
    enum: ["1080p", "4k", "source", "custom"]
  }).notNull(),
  aspectRatio: text("aspect_ratio", { enum: ["16:9", "9:16", "1:1"] }).notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  includeSubtitles: integer("include_subtitles").notNull(),
  outputPath: text("output_path").notNull(),
  renderSnapshotJson: text("render_snapshot_json").notNull(),
  progress: integer("progress").notNull(),
  phase: text("phase", {
    enum: ["preparing", "rendering", "finalizing", "completed"]
  }).notNull(),
  message: text("message").notNull(),
  errorMessage: text("error_message"),
  elapsedMs: integer("elapsed_ms").notNull(),
  estimatedRemainingMs: integer("estimated_remaining_ms"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  startedAt: integer("started_at"),
  completedAt: integer("completed_at")
});

export type ProjectRow = typeof projects.$inferSelect;
export type NewProjectRow = typeof projects.$inferInsert;
export type RecentProjectRow = typeof recentProjects.$inferSelect;
export type MediaAssetRow = typeof mediaAssets.$inferSelect;
export type ProviderConfigRow = typeof providerConfigs.$inferSelect;
export type MediaTaskRow = typeof mediaTasks.$inferSelect;
export type TranscriptRow = typeof transcripts.$inferSelect;
export type TranscriptSegmentRow = typeof transcriptSegments.$inferSelect;
export type SubtitleTrackRow = typeof subtitleTracks.$inferSelect;
export type SubtitleCueRow = typeof subtitleCues.$inferSelect;
export type CropSettingsRow = typeof cropSettings.$inferSelect;
export type SkillPackageRow = typeof skillPackages.$inferSelect;
export type AgentRunRow = typeof agentRuns.$inferSelect;
export type AgentRunStepRow = typeof agentRunSteps.$inferSelect;
export type SkillInvocationRow = typeof skillInvocations.$inferSelect;
export type AnalysisResultRow = typeof analysisResults.$inferSelect;
export type ClipSuggestionRow = typeof clipSuggestions.$inferSelect;
export type TimelineRow = typeof timelines.$inferSelect;
export type TimelineClipRow = typeof timelineClips.$inferSelect;
export type EditVersionRow = typeof editVersions.$inferSelect;
export type ExportJobRow = typeof exportJobs.$inferSelect;
