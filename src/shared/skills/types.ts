export type SkillSourceType = "directory" | "archive";

export type SkillPermission =
  | "read_project_files"
  | "write_project_files"
  | "network"
  | "external_api"
  | "shell";

export type SkillTriggerType = "explicit" | "automatic" | "builtin";

export type SkillInvocationStatus =
  | "awaiting_permission"
  | "running"
  | "succeeded"
  | "denied"
  | "blocked"
  | "failed"
  | "cancelled";

export interface SkillBlockedAction {
  code: "delete_files" | "overwrite_source";
  label: string;
  file: string;
}

export interface SkillFileAccess {
  scope: "project_copy" | "skill_package";
  mode: "read" | "write" | "execute";
  path: string;
}

export interface InstalledSkillSummary {
  id: string;
  name: string;
  description: string;
  version: string | null;
  sourceType: SkillSourceType;
  enabled: boolean;
  hasScripts: boolean;
  permissions: SkillPermission[];
  fileAccesses: SkillFileAccess[];
  blockedActions: SkillBlockedAction[];
  fileTree: string[];
  createdAt: number;
  updatedAt: number;
}

export interface SkillDetail extends InstalledSkillSummary {
  content: string;
}

export interface SkillInvocationSummary {
  id: string;
  runId: string;
  projectId: string;
  mediaAssetId: string;
  skillPackageId: string | null;
  skillName: string;
  triggerType: SkillTriggerType;
  status: SkillInvocationStatus;
  permissions: SkillPermission[];
  fileAccesses: SkillFileAccess[];
  blockedActions: SkillBlockedAction[];
  permissionGranted: boolean | null;
  scriptExecuted: boolean;
  scriptError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ImportSkillInput {
  sourceType: SkillSourceType;
}

export interface UpdateSkillInput {
  skillId: string;
  enabled: boolean;
}

export interface DecideSkillPermissionInput {
  projectId: string;
  invocationId: string;
  allow: boolean;
}
