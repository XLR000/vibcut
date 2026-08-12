import fs from "node:fs";
import path from "node:path";

export interface SkillSandboxProfileInput {
  skillRoot: string;
  scriptPath: string;
  workingCopyPath: string;
  outputDirectory: string | null;
  allowNetwork: boolean;
}

export function buildSkillSandboxProfile(input: SkillSandboxProfileInput): string {
  const skillRoot = canonicalPath(input.skillRoot, "Skill 安装目录不允许使用符号链接");
  const scriptPath = canonicalPath(input.scriptPath, "Skill 脚本路径越界");
  const workingCopyPath = canonicalPath(
    input.workingCopyPath,
    "媒体工作副本不允许使用符号链接"
  );
  const outputDirectory = input.outputDirectory === null
    ? null
    : canonicalPath(input.outputDirectory, "Skill 输出目录不允许使用符号链接");

  assertInside(skillRoot, scriptPath, "Skill 脚本路径越界");

  const rules = [
    "(version 1)",
    "(deny default)",
    "(import \"system.sb\")",
    "(allow process-exec process-fork)",
    "(allow sysctl-read)",
    "(allow file-read-metadata)",
    "(allow file-read*",
    "  (subpath \"/System\")",
    "  (subpath \"/usr/lib\")",
    "  (subpath \"/usr/share\")",
    "  (subpath \"/bin\")",
    "  (subpath \"/usr/bin\")",
    `  (subpath ${profileLiteral(skillRoot)})`,
    `  (literal ${profileLiteral(workingCopyPath)}))`
  ];

  if (outputDirectory !== null) {
    rules.push(`(allow file-write* (subpath ${profileLiteral(outputDirectory)}))`);
  }
  if (input.allowNetwork) rules.push("(allow network*)");

  return `${rules.join("\n")}\n`;
}

function canonicalPath(candidate: string, symlinkMessage: string): string {
  if (fs.lstatSync(candidate).isSymbolicLink()) throw new Error(symlinkMessage);
  return fs.realpathSync(candidate);
}

function assertInside(root: string, candidate: string, message: string): void {
  const relative = path.relative(root, candidate);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error(message);
}

function profileLiteral(value: string): string {
  return JSON.stringify(value)
    .replaceAll("\\u2028", "\\\\u2028")
    .replaceAll("\\u2029", "\\\\u2029");
}
