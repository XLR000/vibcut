import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildSkillSandboxProfile } from "./skillSandboxProfile";

interface FixturePaths {
  projectRoot: string;
  skillRoot: string;
  scriptPath: string;
  workingCopyPath: string;
  outputDirectory: string;
}

let tempRoot: string;
let paths: FixturePaths;

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-sandbox-profile-"));
  const projectRoot = path.join(tempRoot, "project");
  const skillRoot = path.join(tempRoot, "installed-skill");
  const scriptPath = path.join(skillRoot, "scripts", "analyze.sh");
  const workingCopyPath = path.join(projectRoot, "media", "working-copy.mp4");
  const outputRoot = path.join(projectRoot, "analysis", "skill-runs");
  const outputDirectory = path.join(outputRoot, "invocation-1");
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  fs.mkdirSync(path.dirname(workingCopyPath), { recursive: true });
  fs.mkdirSync(outputDirectory, { recursive: true });
  fs.writeFileSync(scriptPath, "#!/bin/sh\n");
  fs.writeFileSync(workingCopyPath, "media");
  paths = { projectRoot, skillRoot, scriptPath, workingCopyPath, outputDirectory };
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe("Skill sandbox profile", () => {
  it("denies network unless it was explicitly approved", () => {
    const denied = buildSkillSandboxProfile({
      ...paths,
      outputDirectory: null,
      allowNetwork: false
    });
    const allowed = buildSkillSandboxProfile({
      ...paths,
      allowNetwork: true
    });

    expect(denied).toContain("(deny default)");
    expect(denied).not.toContain("(allow network*");
    expect(allowed).toContain("(allow network*");
  });

  it("grants read-only paths and only adds writes for an approved output directory", () => {
    const readOnly = buildSkillSandboxProfile({
      ...paths,
      outputDirectory: null,
      allowNetwork: false
    });
    const writable = buildSkillSandboxProfile({
      ...paths,
      allowNetwork: false
    });

    expect(readOnly).toContain(JSON.stringify(fs.realpathSync(paths.skillRoot)));
    expect(readOnly).toContain(JSON.stringify(fs.realpathSync(paths.workingCopyPath)));
    expect(readOnly).not.toContain("(allow file-write*");
    expect(writable).toContain("(allow file-write*");
    expect(writable).toContain(JSON.stringify(fs.realpathSync(paths.outputDirectory)));
  });

  it.each([
    ["Skill root", () => paths.skillRoot],
    ["Skill ancestor", () => path.dirname(paths.skillRoot)],
    ["working-copy parent", () => path.dirname(paths.workingCopyPath)],
    ["arbitrary external directory", () => path.join(tempRoot, "external-output")]
  ])("rejects %s as an output directory", (_label, getOutputDirectory) => {
    const outputDirectory = getOutputDirectory();
    fs.mkdirSync(outputDirectory, { recursive: true });

    expect(() => buildSkillSandboxProfile({
      ...paths,
      outputDirectory,
      allowNetwork: false
    })).toThrow("Skill 输出目录越界");
  });

  it("rejects the derived trusted write root itself as output", () => {
    expect(() => buildSkillSandboxProfile({
      ...paths,
      outputDirectory: path.join(paths.projectRoot, "analysis", "skill-runs"),
      allowNetwork: false
    })).toThrow("Skill 输出目录越界");
  });

  it("rejects an output path whose trusted root resolves outside the project", () => {
    const outsideRoot = path.join(tempRoot, "outside");
    const outsideOutput = path.join(outsideRoot, "skill-runs", "invocation-1");
    fs.mkdirSync(outsideOutput, { recursive: true });
    fs.rmSync(path.join(paths.projectRoot, "analysis"), { recursive: true });
    fs.symlinkSync(outsideRoot, path.join(paths.projectRoot, "analysis"));

    expect(() => buildSkillSandboxProfile({
      ...paths,
      outputDirectory: paths.outputDirectory,
      allowNetwork: false
    })).toThrow("Skill 输出目录越界");
  });

  it("rejects a caller-selected external project root", () => {
    const externalProjectRoot = path.join(tempRoot, "external-project");
    fs.mkdirSync(path.join(externalProjectRoot, "analysis", "skill-runs"), { recursive: true });

    expect(() => buildSkillSandboxProfile({
      ...paths,
      projectRoot: externalProjectRoot,
      outputDirectory: path.join(externalProjectRoot, "analysis", "skill-runs", "invocation-1"),
      allowNetwork: false
    })).toThrow("媒体工作副本路径越界");
  });

  it("rejects a script outside the installed Skill root", () => {
    const outsideScript = path.join(tempRoot, "outside.sh");
    fs.writeFileSync(outsideScript, "#!/bin/sh\n");

    expect(() => buildSkillSandboxProfile({
      ...paths,
      scriptPath: outsideScript,
      outputDirectory: null,
      allowNetwork: false
    })).toThrow("Skill 脚本路径越界");
  });

  it("rejects an entrypoint replaced with a symlink", () => {
    const outsideScript = path.join(tempRoot, "replacement.sh");
    fs.writeFileSync(outsideScript, "#!/bin/sh\n");
    fs.rmSync(paths.scriptPath);
    fs.symlinkSync(outsideScript, paths.scriptPath);

    expect(() => buildSkillSandboxProfile({
      ...paths,
      outputDirectory: null,
      allowNetwork: false
    })).toThrow("Skill 脚本路径越界");
  });

  it("escapes special characters in canonical paths as profile string literals", () => {
    const specialRoot = path.join(tempRoot, "quoted \"line\nseparator\u2028skill");
    const specialScript = path.join(specialRoot, "scripts", "analyze.sh");
    fs.mkdirSync(path.dirname(specialScript), { recursive: true });
    fs.writeFileSync(specialScript, "#!/bin/sh\n");

    const profile = buildSkillSandboxProfile({
      ...paths,
      skillRoot: specialRoot,
      scriptPath: specialScript,
      outputDirectory: null,
      allowNetwork: false
    });

    expect(profile).toContain(JSON.stringify(fs.realpathSync(specialRoot)));
  });

  it("does not grant global file metadata access", () => {
    const profile = buildSkillSandboxProfile({
      ...paths,
      outputDirectory: null,
      allowNetwork: false
    });

    expect(profile).not.toContain("(allow file-read-metadata)\n");
    expect(profile).toContain("file-test-existence");
    expect(profile).toContain(JSON.stringify(fs.realpathSync(paths.workingCopyPath)));
  });
});
