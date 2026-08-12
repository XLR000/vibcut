import type Database from "better-sqlite3";

export const INITIAL_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  project_path TEXT NOT NULL,
  settings_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS recent_projects (
  project_id TEXT PRIMARY KEY NOT NULL,
  last_opened_at INTEGER NOT NULL,
  hidden_at INTEGER,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_projects_deleted_at ON projects(deleted_at);
CREATE INDEX IF NOT EXISTS idx_recent_projects_last_opened ON recent_projects(last_opened_at);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  source_path TEXT NOT NULL,
  working_copy_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  duration_ms INTEGER,
  resolution_json TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_media_assets_project_id ON media_assets(project_id);

CREATE TABLE IF NOT EXISTS provider_configs (
  id TEXT PRIMARY KEY NOT NULL,
  provider_type TEXT NOT NULL,
  display_name TEXT NOT NULL,
  auth_status TEXT NOT NULL,
  model_id TEXT,
  reasoning_level TEXT,
  is_default INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_provider_configs_default
  ON provider_configs(is_default)
  WHERE is_default = 1;

CREATE TABLE IF NOT EXISTS media_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  task_type TEXT NOT NULL,
  provider_id TEXT,
  status TEXT NOT NULL,
  progress INTEGER NOT NULL,
  message TEXT NOT NULL,
  error_message TEXT,
  result_id TEXT,
  result_path TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_media_tasks_project_updated
  ON media_tasks(project_id, updated_at);

CREATE TABLE IF NOT EXISTS transcripts (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  source_asset_id TEXT,
  language TEXT,
  confidence INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (source_asset_id) REFERENCES media_assets(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS transcript_segments (
  id TEXT PRIMARY KEY NOT NULL,
  transcript_id TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  text TEXT NOT NULL,
  confidence INTEGER,
  position INTEGER NOT NULL,
  FOREIGN KEY (transcript_id) REFERENCES transcripts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_transcripts_project_id ON transcripts(project_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_transcripts_media_asset_id
  ON transcripts(media_asset_id);
CREATE INDEX IF NOT EXISTS idx_transcript_segments_transcript_id
  ON transcript_segments(transcript_id, position);

CREATE TABLE IF NOT EXISTS subtitle_tracks (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  transcript_id TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  style TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (transcript_id) REFERENCES transcripts(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_subtitle_tracks_media_asset
  ON subtitle_tracks(media_asset_id);

CREATE TABLE IF NOT EXISTS subtitle_cues (
  id TEXT PRIMARY KEY NOT NULL,
  track_id TEXT NOT NULL,
  transcript_segment_id TEXT NOT NULL,
  text TEXT NOT NULL,
  original_text TEXT NOT NULL,
  hidden INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (track_id) REFERENCES subtitle_tracks(id) ON DELETE CASCADE,
  FOREIGN KEY (transcript_segment_id) REFERENCES transcript_segments(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_subtitle_cues_segment
  ON subtitle_cues(transcript_segment_id);
CREATE INDEX IF NOT EXISTS idx_subtitle_cues_track
  ON subtitle_cues(track_id);

CREATE TABLE IF NOT EXISTS crop_settings (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL,
  crop_x INTEGER NOT NULL,
  crop_y INTEGER NOT NULL,
  crop_scale INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_crop_settings_media_asset
  ON crop_settings(media_asset_id);

CREATE TABLE IF NOT EXISTS skill_packages (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  version TEXT,
  source_type TEXT NOT NULL,
  install_path TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  blocked_actions_json TEXT NOT NULL,
  file_tree_json TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  has_scripts INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_skill_packages_enabled
  ON skill_packages(deleted_at, enabled, updated_at);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  transcript_id TEXT NOT NULL,
  instruction TEXT NOT NULL,
  provider_type TEXT,
  skill_name TEXT NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (transcript_id) REFERENCES transcripts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_agent_runs_project_media
  ON agent_runs(project_id, media_asset_id, updated_at);

CREATE TABLE IF NOT EXISTS agent_run_steps (
  id TEXT PRIMARY KEY NOT NULL,
  run_id TEXT NOT NULL,
  step_key TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  position INTEGER NOT NULL,
  started_at INTEGER,
  ended_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_run_steps_position
  ON agent_run_steps(run_id, position);

CREATE TABLE IF NOT EXISTS skill_invocations (
  id TEXT PRIMARY KEY NOT NULL,
  run_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  skill_package_id TEXT,
  skill_name TEXT NOT NULL,
  skill_content TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  status TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  blocked_actions_json TEXT NOT NULL,
  permission_granted INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  ended_at INTEGER,
  FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (skill_package_id) REFERENCES skill_packages(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_invocations_run
  ON skill_invocations(run_id);
CREATE INDEX IF NOT EXISTS idx_skill_invocations_project
  ON skill_invocations(project_id, updated_at);

CREATE TABLE IF NOT EXISTS analysis_results (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  transcript_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  text TEXT NOT NULL,
  confidence INTEGER,
  metadata_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (transcript_id) REFERENCES transcripts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_analysis_results_project_media
  ON analysis_results(project_id, media_asset_id, start_ms);

CREATE TABLE IF NOT EXISTS clip_suggestions (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  analysis_result_id TEXT,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  original_text TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  risk_level TEXT NOT NULL,
  selected INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (analysis_result_id) REFERENCES analysis_results(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_clip_suggestions_project_media
  ON clip_suggestions(project_id, media_asset_id, start_ms);

CREATE TABLE IF NOT EXISTS timelines (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  source_duration_ms INTEGER NOT NULL,
  current_version_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_timelines_project_media
  ON timelines(project_id, media_asset_id);

CREATE TABLE IF NOT EXISTS timeline_clips (
  id TEXT PRIMARY KEY NOT NULL,
  timeline_id TEXT NOT NULL,
  source_asset_id TEXT NOT NULL,
  source_start_ms INTEGER NOT NULL,
  source_end_ms INTEGER NOT NULL,
  output_start_ms INTEGER NOT NULL,
  output_end_ms INTEGER NOT NULL,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (timeline_id) REFERENCES timelines(id) ON DELETE CASCADE,
  FOREIGN KEY (source_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_timeline_clips_position
  ON timeline_clips(timeline_id, position);

CREATE TABLE IF NOT EXISTS edit_versions (
  id TEXT PRIMARY KEY NOT NULL,
  timeline_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  operation TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (timeline_id) REFERENCES timelines(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_edit_versions_sequence
  ON edit_versions(timeline_id, sequence);

CREATE TABLE IF NOT EXISTS export_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL,
  media_asset_id TEXT NOT NULL,
  timeline_id TEXT NOT NULL,
  status TEXT NOT NULL,
  resolution TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  include_subtitles INTEGER NOT NULL,
  output_path TEXT NOT NULL,
  render_snapshot_json TEXT NOT NULL,
  progress INTEGER NOT NULL,
  phase TEXT NOT NULL,
  message TEXT NOT NULL,
  error_message TEXT,
  elapsed_ms INTEGER NOT NULL,
  estimated_remaining_ms INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  started_at INTEGER,
  completed_at INTEGER,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (timeline_id) REFERENCES timelines(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_export_jobs_project_media
  ON export_jobs(project_id, media_asset_id, updated_at);
`;

export function migrateProviderConfigColumns(sqlite: Database.Database): void {
  const existingColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(provider_configs)").all() as Array<{ name: string }>).map(
      (column) => column.name
    )
  );

  const missingColumns = [
    ["provider_preset", "ALTER TABLE provider_configs ADD COLUMN provider_preset TEXT"],
    ["base_url", "ALTER TABLE provider_configs ADD COLUMN base_url TEXT"],
    ["last_error", "ALTER TABLE provider_configs ADD COLUMN last_error TEXT"],
    [
      "credential_configured",
      "ALTER TABLE provider_configs ADD COLUMN credential_configured INTEGER NOT NULL DEFAULT 0"
    ]
  ] as const;

  for (const [columnName, statement] of missingColumns) {
    if (!existingColumns.has(columnName)) {
      sqlite.exec(statement);
    }
  }
}

export function migrateSkillInvocationColumns(sqlite: Database.Database): void {
  const existingColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(skill_invocations)").all() as Array<{ name: string }>).map(
      (column) => column.name
    )
  );

  const missingColumns = [
    ["script_output_json", "ALTER TABLE skill_invocations ADD COLUMN script_output_json TEXT"],
    ["script_error", "ALTER TABLE skill_invocations ADD COLUMN script_error TEXT"]
  ] as const;

  for (const [columnName, statement] of missingColumns) {
    if (!existingColumns.has(columnName)) sqlite.exec(statement);
  }
}
