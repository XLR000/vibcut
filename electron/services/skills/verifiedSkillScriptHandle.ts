import fs from "node:fs";
import path from "node:path";
import type { SkillSandboxProfileInput } from "./skillSandboxProfile";
import { buildSkillSandboxProfile } from "./skillSandboxProfile";

interface PathIdentity {
  originalPath: string;
  canonicalPath: string;
  device: number;
  inode: number;
  symlinkMessage: string;
}

export interface VerifiedSkillScriptHandle {
  canonicalInput: SkillSandboxProfileInput;
  profile: string;
  scriptFd: number;
}

export function openVerifiedSkillScriptHandle(
  input: SkillSandboxProfileInput
): VerifiedSkillScriptHandle {
  const projectRoot = captureIdentity(input.projectRoot, "项目目录不允许使用符号链接");
  const skillRoot = captureIdentity(input.skillRoot, "Skill 安装目录不允许使用符号链接");
  const scriptIdentity = captureIdentity(input.scriptPath, "Skill 脚本路径越界");
  const workingCopyPath = captureIdentity(
    input.workingCopyPath,
    "媒体工作副本不允许使用符号链接"
  );
  const mediaRoot = captureIdentity(
    path.join(projectRoot.canonicalPath, "media"),
    "媒体工作副本路径越界"
  );
  const trustedOutputRoot = input.outputDirectory === null
    ? null
    : captureIdentity(
      path.join(projectRoot.canonicalPath, "analysis", "skill-runs"),
      "Skill 输出目录越界"
    );
  const outputDirectory = input.outputDirectory === null
    ? null
    : captureIdentity(input.outputDirectory, "Skill 输出目录越界");
  if ((trustedOutputRoot !== null
      && !isStrictInside(projectRoot.canonicalPath, trustedOutputRoot.canonicalPath))
    || (outputDirectory !== null
      && !isStrictInside(projectRoot.canonicalPath, outputDirectory.canonicalPath))
    || (trustedOutputRoot !== null && outputDirectory !== null
      && !isStrictInside(trustedOutputRoot.canonicalPath, outputDirectory.canonicalPath))) {
    throw new Error("Skill 输出目录越界");
  }

  const identities = [projectRoot, skillRoot, mediaRoot, workingCopyPath];
  if (trustedOutputRoot !== null) identities.push(trustedOutputRoot);
  if (outputDirectory !== null) identities.push(outputDirectory);
  const canonicalInput = {
    projectRoot: projectRoot.canonicalPath,
    skillRoot: skillRoot.canonicalPath,
    scriptPath: scriptIdentity.canonicalPath,
    workingCopyPath: workingCopyPath.canonicalPath,
    outputDirectory: outputDirectory?.canonicalPath ?? null,
    allowNetwork: input.allowNetwork
  };
  const profile = buildSkillSandboxProfile(canonicalInput);
  identities.forEach(revalidateIdentity);

  return {
    canonicalInput,
    profile,
    scriptFd: openVerifiedScript(scriptIdentity)
  };
}

function captureIdentity(originalPath: string, symlinkMessage: string): PathIdentity {
  try {
    if (fs.lstatSync(originalPath).isSymbolicLink()) throw new Error(symlinkMessage);
    const canonicalPath = fs.realpathSync(originalPath);
    const stats = fs.statSync(canonicalPath);
    return {
      originalPath,
      canonicalPath,
      device: stats.dev,
      inode: stats.ino,
      symlinkMessage
    };
  } catch {
    throw new Error(symlinkMessage);
  }
}

function revalidateIdentity(identity: PathIdentity): void {
  try {
    if (fs.lstatSync(identity.originalPath).isSymbolicLink()) {
      throw new Error(identity.symlinkMessage);
    }
    if (fs.realpathSync(identity.originalPath) !== identity.canonicalPath) {
      throw new Error(identity.symlinkMessage);
    }
    const stats = fs.statSync(identity.canonicalPath);
    if (stats.dev !== identity.device || stats.ino !== identity.inode) {
      throw new Error(identity.symlinkMessage);
    }
  } catch {
    throw new Error(identity.symlinkMessage);
  }
}

function openVerifiedScript(identity: PathIdentity): number {
  revalidateIdentity(identity);
  const descriptor = fs.openSync(
    identity.canonicalPath,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
  );
  try {
    const stats = fs.fstatSync(descriptor);
    if (!stats.isFile() || stats.dev !== identity.device || stats.ino !== identity.inode) {
      throw new Error(identity.symlinkMessage);
    }
    return descriptor;
  } catch (error) {
    fs.closeSync(descriptor);
    throw error;
  }
}

function isStrictInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}
