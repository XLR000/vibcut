import fs from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { parseDocument } from "yaml";
import type {
  SkillBlockedAction,
  SkillPermission,
  SkillSourceType
} from "../../../src/shared/skills/types";
import { SKILL_SCRIPT_ENTRYPOINT } from "./skillScriptContract";

const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 50 * 1024 * 1024;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_SKILL_MD_BYTES = 256 * 1024;
const MAX_ENTRIES = 500;
const PERMISSIONS: SkillPermission[] = [
  "read_project_files",
  "write_project_files",
  "network",
  "external_api",
  "shell"
];

export interface ParsedSkillPackage {
  name: string;
  description: string;
  version: string | null;
  content: string;
  manifest: Record<string, unknown>;
  permissions: SkillPermission[];
  blockedActions: SkillBlockedAction[];
  hasScripts: boolean;
  fileTree: string[];
  files: Map<string, Uint8Array>;
}

export function parseSkillSource(sourcePath: string, sourceType: SkillSourceType): ParsedSkillPackage {
  const files = sourceType === "archive"
    ? readArchive(sourcePath)
    : readDirectory(sourcePath);
  const skillMd = files.get("SKILL.md");
  if (!skillMd) throw new Error("Skill 包缺少根目录 SKILL.md");
  if (skillMd.byteLength > MAX_SKILL_MD_BYTES) throw new Error("SKILL.md 不能超过 256 KB");
  const content = decodeUtf8(skillMd, "SKILL.md 不是有效的 UTF-8 文本");
  const { manifest, body } = parseFrontmatter(content);
  const fallbackName = path.basename(sourcePath, path.extname(sourcePath));
  const name = readText(manifest.name, fallbackName, 80, "Skill 名称");
  const description = readText(manifest.description, firstParagraph(body) || "未提供说明", 300, "Skill 说明");
  const version = manifest.version === undefined
    ? null
    : readText(manifest.version, "", 40, "Skill 版本");
  const scripts = [...files.entries()].filter(([file]) => file.startsWith("scripts/"));
  if (scripts.length > 0 && !files.has(SKILL_SCRIPT_ENTRYPOINT)) {
    throw new Error(`Skill 包缺少脚本入口：${SKILL_SCRIPT_ENTRYPOINT}`);
  }
  const safety = inspectScripts(scripts, readDeclaredPermissions(manifest.permissions));
  return {
    name,
    description,
    version,
    content,
    manifest: { ...manifest, name, description, version },
    permissions: safety.permissions,
    blockedActions: safety.blockedActions,
    hasScripts: scripts.length > 0,
    fileTree: [...files.keys()].sort((left, right) => left.localeCompare(right)),
    files
  };
}

function readDirectory(sourcePath: string): Map<string, Uint8Array> {
  const root = fs.lstatSync(sourcePath);
  if (!root.isDirectory() || root.isSymbolicLink()) throw new Error("请选择真实的 Skill 文件夹");
  const files = new Map<string, Uint8Array>();
  let totalBytes = 0;
  const visit = (directory: string, prefix: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      validateRelativePath(relative);
      const absolute = path.join(directory, entry.name);
      const stat = fs.lstatSync(absolute);
      if (stat.isSymbolicLink()) throw new Error(`Skill 包不允许符号链接：${relative}`);
      if (stat.isDirectory()) {
        visit(absolute, relative);
        continue;
      }
      if (!stat.isFile()) throw new Error(`Skill 包包含不支持的文件类型：${relative}`);
      if (files.size >= MAX_ENTRIES) throw new Error("Skill 包文件数量不能超过 500 个");
      if (stat.size > MAX_FILE_BYTES) throw new Error(`Skill 文件不能超过 5 MB：${relative}`);
      totalBytes += stat.size;
      if (totalBytes > MAX_EXPANDED_BYTES) throw new Error("Skill 包总大小不能超过 50 MB");
      addFile(files, relative, fs.readFileSync(absolute));
    }
  };
  visit(sourcePath, "");
  return files;
}

function readArchive(sourcePath: string): Map<string, Uint8Array> {
  const stat = fs.statSync(sourcePath);
  if (!stat.isFile() || path.extname(sourcePath).toLowerCase() !== ".zip") {
    throw new Error("请选择 ZIP 格式的 Skill 包");
  }
  if (stat.size > MAX_ARCHIVE_BYTES) throw new Error("Skill 压缩包不能超过 20 MB");
  let entries = 0;
  let expandedBytes = 0;
  const unpacked = unzipSync(fs.readFileSync(sourcePath), {
    filter(info) {
      entries += 1;
      if (entries > MAX_ENTRIES) throw new Error("Skill 包文件数量不能超过 500 个");
      const relative = validateRelativePath(info.name);
      if (info.originalSize > MAX_FILE_BYTES) throw new Error(`Skill 文件不能超过 5 MB：${relative}`);
      expandedBytes += info.originalSize;
      if (expandedBytes > MAX_EXPANDED_BYTES) throw new Error("Skill 包解压后不能超过 50 MB");
      return !info.name.replaceAll("\\", "/").endsWith("/");
    }
  });
  const files = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(unpacked)) addFile(files, validateRelativePath(name), data);
  return stripSingleWrapper(files);
}

function stripSingleWrapper(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  if (files.has("SKILL.md")) return files;
  const roots = new Set([...files.keys()].map((file) => file.split("/")[0]));
  if (roots.size !== 1) return files;
  const root = [...roots][0];
  if (!files.has(`${root}/SKILL.md`)) return files;
  const stripped = new Map<string, Uint8Array>();
  for (const [file, data] of files) addFile(stripped, file.slice(root.length + 1), data);
  return stripped;
}

function addFile(files: Map<string, Uint8Array>, relative: string, data: Uint8Array): void {
  const collision = [...files.keys()].some((file) => file.toLowerCase() === relative.toLowerCase());
  if (collision) throw new Error(`Skill 包包含重复文件名：${relative}`);
  files.set(relative, data);
}

function validateRelativePath(input: string): string {
  if (!input || input.includes("\0")) throw new Error("Skill 包包含非法文件路径");
  const portable = input.replaceAll("\\", "/");
  if (portable.startsWith("/") || /^[A-Za-z]:\//u.test(portable)) {
    throw new Error(`Skill 包包含绝对路径：${input}`);
  }
  if (portable.split("/").includes("..")) {
    throw new Error(`Skill 包包含路径穿越：${input}`);
  }
  const normalized = path.posix.normalize(portable);
  if (normalized === ".") throw new Error(`Skill 包包含非法文件路径：${input}`);
  return normalized;
}

function parseFrontmatter(content: string): { manifest: Record<string, unknown>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(content);
  if (!match) return { manifest: {}, body: content };
  const document = parseDocument(match[1]);
  if (document.errors.length > 0) throw new Error(`SKILL.md 元数据无效：${document.errors[0].message}`);
  const parsed: unknown = document.toJS({ maxAliasCount: 20 });
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("SKILL.md 元数据必须是对象");
  }
  return { manifest: parsed as Record<string, unknown>, body: content.slice(match[0].length) };
}

function inspectScripts(
  scripts: Array<[string, Uint8Array]>,
  declared: SkillPermission[]
): { permissions: SkillPermission[]; blockedActions: SkillBlockedAction[] } {
  const permissions = new Set<SkillPermission>(declared);
  const blocked = new Map<string, SkillBlockedAction>();
  if (scripts.length > 0) permissions.add("read_project_files");
  for (const [file, data] of scripts) {
    const text = new TextDecoder().decode(data).toLowerCase();
    if (/writefile|appendfile|createwritestream|open\([^)]*["']w|\btruncate\b/u.test(text)) permissions.add("write_project_files");
    if (/\bfetch\b|https?:\/\/|\bcurl\b|\bwget\b|\brequests\.|\bsocket\b/u.test(text)) permissions.add("network");
    if (/api[_-]?key|\bopenai\b|\banthropic\b|external[_-]?api/u.test(text)) permissions.add("external_api");
    if (file.endsWith(".sh") || /child_process|\bexec(sync)?\b|\bspawn(sync)?\b|\bsystem\(|\bpopen\(/u.test(text)) permissions.add("shell");
    if (/rm\s+-|unlink|rmdir|removesync|fs\.rm\b|shutil\.rmtree/u.test(text)) {
      blocked.set(`delete:${file}`, { code: "delete_files", label: "删除文件或目录", file });
    }
    if (/(source|original).{0,80}(write|truncate|overwrite)|(write|truncate|overwrite).{0,80}(source|original)/u.test(text)) {
      blocked.set(`overwrite:${file}`, { code: "overwrite_source", label: "覆盖原始素材或源文件", file });
    }
  }
  return { permissions: PERMISSIONS.filter((permission) => permissions.has(permission)), blockedActions: [...blocked.values()] };
}

function readDeclaredPermissions(value: unknown): SkillPermission[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => !PERMISSIONS.includes(item as SkillPermission))) {
    throw new Error("SKILL.md permissions 包含不支持的权限");
  }
  return value as SkillPermission[];
}

function readText(value: unknown, fallback: string, maxLength: number, label: string): string {
  const text = value === undefined ? fallback.trim() : typeof value === "string" ? value.trim() : "";
  if (!text) throw new Error(`${label}不能为空`);
  if ([...text].length > maxLength) throw new Error(`${label}不能超过 ${maxLength} 个字符`);
  return text;
}

function firstParagraph(body: string): string {
  return body.split(/\r?\n/u).map((line) => line.trim())
    .find((line) => line && !line.startsWith("#")) ?? "";
}

function decodeUtf8(data: Uint8Array, errorMessage: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new Error(errorMessage);
  }
}
