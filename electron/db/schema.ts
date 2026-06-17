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
    enum: ["not_configured", "connecting", "connected", "error"]
  }).notNull(),
  modelId: text("model_id"),
  reasoningLevel: text("reasoning_level"),
  isDefault: integer("is_default").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export type ProjectRow = typeof projects.$inferSelect;
export type NewProjectRow = typeof projects.$inferInsert;
export type RecentProjectRow = typeof recentProjects.$inferSelect;
export type MediaAssetRow = typeof mediaAssets.$inferSelect;
export type ProviderConfigRow = typeof providerConfigs.$inferSelect;
