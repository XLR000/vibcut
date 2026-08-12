import { z } from "zod";

export const SKILL_SCRIPT_ENTRYPOINT = "scripts/analyze.sh";
export const SKILL_SCRIPT_CONTEXT_MAX_BYTES = 65_536;
const SAFE_SKILL_SCRIPT_ERRORS = new Set([
  "Skill 脚本输出不是有效 JSON",
  "输出不是有效 JSON",
  "Skill 脚本输出协议无效",
  "Skill 脚本执行已取消",
  "Skill 脚本执行超时",
  "Skill 脚本输出超过 1 MB",
  "Skill 脚本执行失败",
  "当前 macOS 无法提供 Skill 脚本隔离，已阻止执行",
  "尚未获得本次执行授权",
  "Skill 已卸载或安装文件丢失",
  "Skill 调用上下文不一致",
  "项目目录不允许使用符号链接",
  "媒体工作副本不允许使用符号链接",
  "媒体工作副本路径越界",
  "Skill 输出目录越界",
  "Skill 脚本路径越界",
  "Skill 安装目录不允许使用符号链接"
]);

export interface SkillScriptInputV1 {
  schemaVersion: 1;
  invocationId: string;
  instruction: string;
  media: { fileName: string; workingCopyPath: string };
  transcript: {
    language: string | null;
    segments: Array<{ startMs: number; endMs: number; text: string }>;
  };
  outputDirectory: string | null;
}

export interface SkillScriptOutputV1 {
  schemaVersion: 1;
  analysisContext: string;
}

const skillScriptOutputSchema = z.object({
  schemaVersion: z.literal(1),
  analysisContext: z.string().trim().min(1)
}).strict();

export function serializeSkillScriptInput(input: SkillScriptInputV1): string {
  return JSON.stringify(input);
}

export function parseSkillScriptOutput(stdout: string): SkillScriptOutputV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error("Skill 脚本输出不是有效 JSON");
  }

  const result = skillScriptOutputSchema.safeParse(parsed);
  if (!result.success || Buffer.byteLength(result.data.analysisContext, "utf8") > SKILL_SCRIPT_CONTEXT_MAX_BYTES) {
    throw new Error("Skill 脚本输出协议无效");
  }
  return result.data;
}

export function sanitizeSkillScriptError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  return SAFE_SKILL_SCRIPT_ERRORS.has(message) ? message : "Skill 脚本执行失败";
}
