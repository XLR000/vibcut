import { z } from "zod";

export const SKILL_SCRIPT_ENTRYPOINT = "scripts/analyze.sh";
export const SKILL_SCRIPT_CONTEXT_MAX_BYTES = 65_536;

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
