import fs from "node:fs";
import path from "node:path";

export interface SkillSandboxProfileInput {
  projectRoot: string;
  skillRoot: string;
  scriptPath: string;
  workingCopyPath: string;
  outputDirectory: string | null;
  allowNetwork: boolean;
}

const SYSTEM_READ_PATHS = [
  "/Library/Apple",
  "/System",
  "/bin",
  "/usr/bin",
  "/usr/lib",
  "/usr/share"
] as const;

const SYSTEM_EXECUTABLE_PATHS = [
  "/Library/Apple",
  "/System",
  "/bin",
  "/usr/bin",
  "/usr/lib"
] as const;

const SYSTEM_READ_LITERALS = [
  "/",
  "/dev/null",
  "/dev/random",
  "/dev/urandom",
  "/dev/zero",
  "/private/etc/localtime",
  "/private/etc/passwd",
  "/private/etc/protocols",
  "/private/etc/services",
  "/private/var/select/sh"
] as const;

export function buildSkillSandboxProfile(input: SkillSandboxProfileInput): string {
  const projectRoot = canonicalPath(input.projectRoot, "项目目录不允许使用符号链接");
  const skillRoot = canonicalPath(input.skillRoot, "Skill 安装目录不允许使用符号链接");
  const scriptPath = canonicalPath(input.scriptPath, "Skill 脚本路径越界");
  const workingCopyPath = canonicalPath(
    input.workingCopyPath,
    "媒体工作副本不允许使用符号链接"
  );
  const mediaRoot = canonicalPath(
    path.join(projectRoot, "media"),
    "媒体工作副本路径越界"
  );
  assertInside(skillRoot, scriptPath, "Skill 脚本路径越界");
  if (!isStrictInside(mediaRoot, workingCopyPath)) throw new Error("媒体工作副本路径越界");

  const trustedOutputRoot = input.outputDirectory === null
    ? null
    : canonicalPath(
      path.join(projectRoot, "analysis", "skill-runs"),
      "Skill 输出目录越界"
    );
  const outputDirectory = input.outputDirectory === null
    ? null
    : canonicalPath(input.outputDirectory, "Skill 输出目录越界");

  assertWritablePath(projectRoot, trustedOutputRoot, outputDirectory, skillRoot, workingCopyPath);

  const approvedReadPaths = [skillRoot, workingCopyPath];
  const metadataPaths = uniquePaths([
    ...SYSTEM_READ_LITERALS,
    ...SYSTEM_READ_PATHS,
    ...approvedReadPaths,
    ...(outputDirectory === null ? [] : [outputDirectory]),
    ...approvedReadPaths.flatMap(pathAncestors),
    ...(outputDirectory === null ? [] : pathAncestors(outputDirectory))
  ]);
  const rules = [
    "(version 1)",
    "(deny default)",
    "(allow process-exec process-fork)",
    "(allow syscall-unix",
    "  (syscall-number SYS___mac_syscall SYS_getfsstat SYS_getfsstat64)",
    "  (syscall-number SYS_map_with_linking_np SYS_open SYS_openat)",
    "  (syscall-number SYS_fstatat SYS_fstatat64 SYS_dup SYS_debug_syscall_reject))",
    "(allow system-fcntl (fcntl-command F_ADDFILESIGS_RETURN F_CHECK_LV F_GETPATH))",
    "(allow system-mac-syscall (mac-policy-name \"vnguard\"))",
    "(allow system-mac-syscall",
    "  (require-all (mac-policy-name \"Sandbox\") (mac-syscall-number 2)))",
    "(allow system-mac-syscall",
    "  (require-all (mac-policy-name \"Sandbox\") (mac-syscall-number 67)))",
    "(allow file-map-executable",
    ...SYSTEM_EXECUTABLE_PATHS.map((value) => `  (subpath ${profileLiteral(value)})`),
    ")",
    "(allow file-read* file-test-existence",
    ...SYSTEM_READ_PATHS.map((value) => `  (subpath ${profileLiteral(value)})`),
    ...SYSTEM_READ_LITERALS.map((value) => `  (literal ${profileLiteral(value)})`),
    `  (subpath ${profileLiteral(skillRoot)})`,
    `  (literal ${profileLiteral(workingCopyPath)})`,
    ...uniquePaths(approvedReadPaths.flatMap(pathAncestors))
      .map((value) => `  (literal ${profileLiteral(value)})`),
    ")",
    "(allow file-read-metadata file-test-existence",
    ...metadataPaths.map((value) => `  (literal ${profileLiteral(value)})`),
    ...SYSTEM_READ_PATHS.map((value) => `  (subpath ${profileLiteral(value)})`),
    `  (subpath ${profileLiteral(skillRoot)})`,
    ")",
    "(allow file-write-data (literal \"/dev/null\") (literal \"/dev/zero\"))",
    "(allow file-read-data file-write-data file-test-existence (subpath \"/dev/fd\"))"
  ];

  if (outputDirectory !== null) {
    rules.push(`(allow file-write* (subpath ${profileLiteral(outputDirectory)}))`);
  }
  if (input.allowNetwork) rules.push("(allow network*)");

  return `${rules.join("\n")}\n`;
}

function assertWritablePath(
  projectRoot: string,
  trustedOutputRoot: string | null,
  outputDirectory: string | null,
  skillRoot: string,
  workingCopyPath: string
): void {
  if (trustedOutputRoot === null || outputDirectory === null) return;
  if (!isStrictInside(projectRoot, trustedOutputRoot)
    || !isStrictInside(projectRoot, outputDirectory)) {
    throw new Error("Skill 输出目录越界");
  }
  if (!isStrictInside(trustedOutputRoot, outputDirectory)) throw new Error("Skill 输出目录越界");
  for (const writablePath of [trustedOutputRoot, outputDirectory]) {
    if (pathsOverlap(writablePath, skillRoot) || pathsOverlap(writablePath, workingCopyPath)) {
      throw new Error("Skill 输出目录越界");
    }
  }
}

function canonicalPath(candidate: string, symlinkMessage: string): string {
  try {
    if (fs.lstatSync(candidate).isSymbolicLink()) throw new Error(symlinkMessage);
    return fs.realpathSync(candidate);
  } catch {
    throw new Error(symlinkMessage);
  }
}

function assertInside(root: string, candidate: string, message: string): void {
  if (!isInsideOrEqual(root, candidate)) throw new Error(message);
}

function isStrictInside(root: string, candidate: string): boolean {
  return root !== candidate && isInsideOrEqual(root, candidate);
}

function isInsideOrEqual(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function pathsOverlap(left: string, right: string): boolean {
  return isInsideOrEqual(left, right) || isInsideOrEqual(right, left);
}

function pathAncestors(candidate: string): string[] {
  const ancestors: string[] = [];
  let current = path.dirname(candidate);
  while (true) {
    ancestors.push(current);
    const parent = path.dirname(current);
    if (parent === current) return ancestors;
    current = parent;
  }
}

function uniquePaths(paths: readonly string[]): string[] {
  return [...new Set(paths)];
}

function profileLiteral(value: string): string {
  return JSON.stringify(value)
    .replaceAll("\\u2028", "\\\\u2028")
    .replaceAll("\\u2029", "\\\\u2029");
}
