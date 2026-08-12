import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppDatabase, type AppDatabase } from "../../db/client";
import {
  agentRuns,
  agentRunSteps,
  mediaAssets,
  projects,
  providerConfigs,
  transcriptSegments,
  transcripts
} from "../../db/schema";
import { ProviderConfigService } from "../providerConfigService";
import { SuggestionService } from "../suggestionService";
import { TranscriptService } from "../transcriptService";
import { AgentRuntime } from "./agentRuntime";
import { AgentRunService } from "./agentRunService";
import { createPlaceholderProviderAdapters } from "./providerAdapters";
import { SkillPackageService } from "../skills/skillPackageService";
import { SkillPermissionService } from "../skills/skillPermissionService";
import { SkillSelector } from "../skills/skillSelector";
import { SkillExecutionService } from "../skills/skillExecutionService";

const describeOnMac = process.platform === "darwin" ? describe : describe.skip;

let tempDir: string;
let database: AppDatabase;
let agentIndex: number;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-agent-run-"));
  database = createAppDatabase(path.join(tempDir, "test.sqlite"));
  agentIndex = 0;
  seedTranscript(database);
});

afterEach(() => {
  database?.sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("AgentRunService", () => {
  it("persists execution steps and generated suggestions", async () => {
    const service = createService(new AgentRuntime(createPlaceholderProviderAdapters()));
    const initial = service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "节奏紧一点"
    });

    expect(initial.run?.status).toBe("queued");
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));

    const state = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(state.run?.steps).toHaveLength(4);
    expect(state.run?.steps.every((step) => step.status === "succeeded")).toBe(true);
    expect(state.suggestions).toContainEqual(expect.objectContaining({
      action: "remove_pause",
      riskLevel: "low",
      selected: true
    }));
  });

  it("reuses the default run for the same transcript", async () => {
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const service = createService({ analyze });

    const first = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });
    const second = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(second.run?.id).toBe(first.run?.id);
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));
    const third = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(third.run?.id).toBe(first.run?.id);
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("does not automatically restart a cancelled default run", async () => {
    const analyze = vi.fn(({ signal }: { signal?: AbortSignal }) =>
      new Promise<never>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
      })
    );
    const service = createService({ analyze });
    const initial = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    service.cancel(initial.run!.id);

    const ensured = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(ensured.run?.id).toBe(initial.run?.id);
    expect(ensured.run?.status).toBe("cancelled");
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("uses an explicitly selected document Skill and records the invocation", async () => {
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const skills = createSkillServices();
    const installed = installSkill(skills.packages, "短视频重组", "重组表达", false);
    const service = createService({ analyze }, skills);

    service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "重组这条视频",
      skillId: installed.id
    });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));

    const state = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(state.run?.skillName).toBe("短视频重组");
    expect(state.run?.steps.find((step) => step.key === "skill")?.message).toContain("按用户指定");
    expect(analyze).toHaveBeenCalledWith(expect.objectContaining({
      skillRules: expect.stringContaining("保留核心观点")
    }));
    expect(analyze.mock.calls[0]?.[0]?.skillRules.match(/保留核心观点/g)).toHaveLength(1);
    expect(analyze.mock.calls[0]?.[0]?.instruction).not.toContain("保留核心观点");
    expect(skills.permissions.getForRun(state.run!.id)).toEqual(expect.objectContaining({
      triggerType: "explicit",
      status: "succeeded"
    }));
  });

  it("executes an approved script before analysis and supplies its context once", async () => {
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const executeSkill = vi.fn().mockResolvedValue({
      schemaVersion: 1,
      analysisContext: "动态脚本规则"
    });
    const skills = createSkillServices();
    const installed = installSkill(skills.packages, "脚本节奏", "脚本分析节奏", true);
    const staticSkillRules = skills.packages.getDetail(installed.id).content;
    const service = createService({ analyze }, skills, { execute: executeSkill });

    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "分析节奏", skillId: installed.id });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("awaiting_permission"));
    const waiting = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(waiting.permissionRequest).toEqual(expect.objectContaining({ skillName: "脚本节奏" }));
    expect(executeSkill).not.toHaveBeenCalled();
    expect(analyze).not.toHaveBeenCalled();

    service.decidePermission({
      projectId: "project-1",
      invocationId: waiting.permissionRequest!.id,
      allow: true
    });
    await vi.waitFor(() => expect(analyze).toHaveBeenCalledTimes(1));
    expect(executeSkill).toHaveBeenCalledTimes(1);
    expect(executeSkill.mock.calls[0]?.[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(analyze).toHaveBeenCalledWith(expect.objectContaining({
      skillRules: `${staticSkillRules}\n\n动态脚本规则`
    }));
    expect(analyze.mock.calls[0]?.[0]?.skillRules.match(/保留核心观点。/g)).toHaveLength(1);
    expect(analyze.mock.calls[0]?.[0]?.skillRules.match(/动态脚本规则/g)).toHaveLength(1);
    expect(service.getState({ projectId: "project-1", mediaAssetId: "video-1" }).permissionRequest).toBeNull();
  });

  it("cancels a pending approved script without analyzing or replacing suggestions", async () => {
    let executionCancelled = false;
    const executeSkill = vi.fn(({ signal }: { signal?: AbortSignal }) =>
      new Promise<never>((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          executionCancelled = true;
          reject(new Error("cancelled"));
        }, { once: true });
      })
    );
    const skills = createSkillServices();
    const initialService = createService(new AgentRuntime([]), skills, { execute: executeSkill });
    initialService.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "建立建议" });
    await vi.waitFor(() => expect(initialService.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));
    const beforeCancellation = initialService.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(beforeCancellation.suggestions).not.toHaveLength(0);

    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const installed = installSkill(skills.packages, "取消脚本", "测试脚本取消", true);
    const service = createService({ analyze }, skills, { execute: executeSkill });
    const started = service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "分析",
      skillId: installed.id
    });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("awaiting_permission"));
    const waiting = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    service.decidePermission({ projectId: "project-1", invocationId: waiting.permissionRequest!.id, allow: true });

    await vi.waitFor(() => expect(executeSkill).toHaveBeenCalledTimes(1));
    const signal = executeSkill.mock.calls[0]?.[0]?.signal;
    service.cancel(started.run!.id);

    expect(signal?.aborted).toBe(true);
    await vi.waitFor(() => expect(executionCancelled).toBe(true));
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("cancelled"));
    expect(skills.permissions.getForRun(started.run!.id)?.status).toBe("cancelled");
    expect(service.getState({ projectId: "project-1", mediaAssetId: "video-1" }).suggestions)
      .toEqual(beforeCancellation.suggestions);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(analyze).not.toHaveBeenCalled();
  });

  it("fails without analyzing or replacing suggestions when approved script execution fails", async () => {
    const executeSkill = vi.fn().mockRejectedValue(new Error("脚本失败"));
    const skills = createSkillServices();
    const service = createService(new AgentRuntime([]), skills, { execute: executeSkill });
    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "建立建议" });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));
    const beforeFailure = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(beforeFailure.suggestions).not.toHaveLength(0);

    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const installed = installSkill(skills.packages, "失败脚本", "失败时不得分析", true);
    const failingService = createService({ analyze }, skills, { execute: executeSkill });

    failingService.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "分析", skillId: installed.id });
    await vi.waitFor(() => expect(failingService.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("awaiting_permission"));
    const waiting = failingService.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    failingService.decidePermission({ projectId: "project-1", invocationId: waiting.permissionRequest!.id, allow: true });

    await vi.waitFor(() => expect(failingService.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("failed"));
    const afterFailure = failingService.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(executeSkill).toHaveBeenCalledTimes(1);
    expect(analyze).not.toHaveBeenCalled();
    expect(afterFailure.suggestions).toEqual(beforeFailure.suggestions);
  });

  describeOnMac("with the real Skill runner", () => {
    it("rejects invalid UTF-8 without invoking runtime or replacing suggestions", async () => {
      const initialService = createService(new AgentRuntime([]));
      initialService.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "建立建议" });
      await vi.waitFor(() => expect(initialService.getState({
        projectId: "project-1",
        mediaAssetId: "video-1"
      }).run?.status).toBe("succeeded"));
      const beforeFailure = initialService.getState({ projectId: "project-1", mediaAssetId: "video-1" });

      const skills = createSkillServices();
      const installed = installSkill(
        skills.packages,
        "非法字节脚本",
        "输出非法 UTF-8",
        true,
        [
          "printf '%s' '{\"schemaVersion\":1,\"analysisContext\":\"'",
          "printf '\\377'",
          "printf '%s' '\"}'"
        ].join("\n")
      );
      const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
      const service = createService(
        { analyze },
        skills,
        new SkillExecutionService({ database })
      );

      service.start({
        projectId: "project-1",
        mediaAssetId: "video-1",
        instruction: "分析",
        skillId: installed.id
      });
      await vi.waitFor(() => expect(service.getState({
        projectId: "project-1",
        mediaAssetId: "video-1"
      }).run?.status).toBe("awaiting_permission"));
      const waiting = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
      service.decidePermission({
        projectId: "project-1",
        invocationId: waiting.permissionRequest!.id,
        allow: true
      });

      await vi.waitFor(() => expect(service.getState({
        projectId: "project-1",
        mediaAssetId: "video-1"
      }).run?.status).toBe("failed"));
      expect(analyze).not.toHaveBeenCalled();
      expect(service.getState({ projectId: "project-1", mediaAssetId: "video-1" }).suggestions)
        .toEqual(beforeFailure.suggestions);
    });
  });

  it("fails an approved script invocation when the execution service is not connected", async () => {
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const skills = createSkillServices();
    const installed = installSkill(skills.packages, "未接线脚本", "测试服务缺失", true);
    const noExecutor = createService({ analyze }, skills);

    noExecutor.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "分析", skillId: installed.id });
    await vi.waitFor(() => expect(noExecutor.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("awaiting_permission"));
    const waiting = noExecutor.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    noExecutor.decidePermission({ projectId: "project-1", invocationId: waiting.permissionRequest!.id, allow: true });

    await vi.waitFor(() => expect(noExecutor.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.errorMessage).toBe("Skill 脚本执行服务未连接"));
    expect(analyze).not.toHaveBeenCalled();
  });

  it("cancels the run without invoking the runtime when script permission is denied", async () => {
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const skills = createSkillServices();
    const installed = installSkill(skills.packages, "脚本拒绝", "测试拒绝授权", true);
    const service = createService({ analyze }, skills);

    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "分析", skillId: installed.id });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("awaiting_permission"));
    const waiting = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });

    service.decidePermission({
      projectId: "project-1",
      invocationId: waiting.permissionRequest!.id,
      allow: false
    });

    const denied = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(denied.run).toEqual(expect.objectContaining({ status: "cancelled" }));
    expect(skills.permissions.getForRun(denied.run!.id)?.status).toBe("denied");
    expect(analyze).not.toHaveBeenCalled();
  });

  it("blocks a destructive script before permission can be granted", async () => {
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const skills = createSkillServices();
    const installed = installSkill(skills.packages, "危险脚本", "危险测试", true, "rm -rf original_source");
    const service = createService({ analyze }, skills);

    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "执行", skillId: installed.id });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("failed"));

    const state = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(state.run?.errorMessage).toContain("禁止动作");
    expect(state.permissionRequest).toBeNull();
    expect(analyze).not.toHaveBeenCalled();
  });

  it("keeps previous suggestions when a connected provider fails", async () => {
    const service = createService(new AgentRuntime(createPlaceholderProviderAdapters()));
    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "去停顿" });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));
    const previousSuggestions = service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).suggestions;
    database.db.insert(providerConfigs).values({
      id: "provider-1",
      providerType: "Codex",
      displayName: "Codex",
      authStatus: "connected",
      modelId: null,
      reasoningLevel: null,
      isDefault: 1,
      createdAt: 1,
      updatedAt: 1
    }).run();

    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "再分析" });
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("failed"));

    const failed = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(failed.run?.errorMessage).toContain("Codex Agent 尚未连接");
    expect(failed.suggestions).toEqual(previousSuggestions);
    expect(service.ensureDefault({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.id).toBe(failed.run?.id);
  });

  it("does not pass an invalid default third-party provider to the agent runtime", async () => {
    database.db.insert(providerConfigs).values({
      id: "legacy-provider",
      providerType: "ThirdPartyAPI",
      displayName: "Legacy API",
      authStatus: "connected",
      modelId: "gpt-compatible",
      reasoningLevel: null,
      providerPreset: "custom-responses",
      baseUrl: "https://legacy-user@api.example.com/v1?query=example",
      lastError: null,
      credentialConfigured: 1,
      isDefault: 1,
      createdAt: 1,
      updatedAt: 1
    }).run();
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const service = createService({ analyze });

    service.start({ projectId: "project-1", mediaAssetId: "video-1", instruction: "继续分析" });

    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));
    expect(analyze).toHaveBeenCalledWith(expect.objectContaining({ provider: null }));
  });

  it("cancels an active run without replacing suggestions", async () => {
    const analyze = vi.fn(({ signal }: { signal?: AbortSignal }) =>
      new Promise<never>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
      })
    );
    const service = createService({ analyze });
    const initial = service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "分析"
    });
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());

    const cancelled = service.cancel(initial.run!.id);

    expect(cancelled.run?.status).toBe("cancelled");
    expect(cancelled.run?.errorMessage).toBe("Agent 分析已取消");
  });

  it("does not restart a queued run cancelled by a newer request", async () => {
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const service = createService({ analyze });
    const first = service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "第一次分析"
    });
    const second = service.start({
      projectId: "project-1",
      mediaAssetId: "video-1",
      instruction: "第二次分析"
    });

    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));

    const runs = database.db.select().from(agentRuns).all();
    expect(runs.find((run) => run.id === first.run?.id)?.status).toBe("cancelled");
    expect(runs.find((run) => run.id === second.run?.id)?.status).toBe("succeeded");
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("marks an interrupted persisted run as failed on restart", () => {
    database.db.insert(agentRuns).values({
      id: "run-interrupted",
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcriptId: "transcript-1",
      instruction: "分析",
      providerType: null,
      skillName: "内置口播粗剪",
      status: "running",
      errorMessage: null,
      createdAt: 1,
      updatedAt: 1,
      completedAt: null
    }).run();
    database.db.insert(agentRunSteps).values({
      id: "step-1",
      runId: "run-interrupted",
      key: "analysis",
      label: "分析字幕",
      status: "running",
      message: "处理中",
      position: 0,
      startedAt: 1,
      endedAt: null,
      createdAt: 1,
      updatedAt: 1
    }).run();

    const service = createService(new AgentRuntime([]));
    const state = service.getState({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(state.run).toEqual(expect.objectContaining({
      status: "failed",
      errorMessage: "应用已重启，Agent 分析已中断，请重试"
    }));
    expect(state.run?.steps[0].status).toBe("failed");
  });

  it("resumes an interrupted persisted run once through ensureDefault", async () => {
    database.db.insert(agentRuns).values({
      id: "run-interrupted",
      projectId: "project-1",
      mediaAssetId: "video-1",
      transcriptId: "transcript-1",
      instruction: "分析",
      providerType: null,
      skillName: "内置口播粗剪",
      status: "running",
      errorMessage: null,
      createdAt: 1,
      updatedAt: 1,
      completedAt: null
    }).run();
    const analyze = vi.fn().mockResolvedValue({ detections: [], providerType: null });
    const service = createService({ analyze });

    const resumed = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });

    expect(resumed.run?.id).not.toBe("run-interrupted");
    await vi.waitFor(() => expect(service.getState({
      projectId: "project-1",
      mediaAssetId: "video-1"
    }).run?.status).toBe("succeeded"));
    const ensured = service.ensureDefault({ projectId: "project-1", mediaAssetId: "video-1" });
    expect(ensured.run?.id).toBe(resumed.run?.id);
    expect(analyze).toHaveBeenCalledTimes(1);
  });
});

function createService(
  runtime: Pick<AgentRuntime, "analyze">,
  skills?: ReturnType<typeof createSkillServices>,
  skillExecution?: Pick<SkillExecutionService, "execute">
): AgentRunService {
  return new AgentRunService({
    database,
    transcriptService: new TranscriptService(database),
    suggestionService: new SuggestionService(database),
    providerConfigService: new ProviderConfigService({ database }),
    runtime,
    skillSelector: skills?.selector,
    skillPermissions: skills?.permissions,
    skillExecution,
    idFactory: () => `agent-${++agentIndex}`
  });
}

function createSkillServices() {
  let packageIndex = 0;
  let invocationIndex = 0;
  const packages = new SkillPackageService(
    database,
    path.join(tempDir, "app-data"),
    Date.now,
    () => `package-${++packageIndex}`
  );
  return {
    packages,
    selector: new SkillSelector(packages),
    permissions: new SkillPermissionService(database, Date.now, () => `invocation-${++invocationIndex}`)
  };
}

function installSkill(
  packages: SkillPackageService,
  name: string,
  description: string,
  scripts: boolean,
  script = "console.log('analyze')"
) {
  const source = path.join(tempDir, `source-${name}`);
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(
    path.join(source, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n# ${name}\n\n保留核心观点。\n`
  );
  if (scripts) {
    fs.mkdirSync(path.join(source, "scripts"));
    fs.writeFileSync(path.join(source, "scripts", "analyze.sh"), script);
  }
  return packages.import(source, "directory");
}

function seedTranscript(target: AppDatabase): void {
  const workingCopyPath = path.join(tempDir, "media", "video.mp4");
  fs.mkdirSync(path.dirname(workingCopyPath), { recursive: true });
  fs.writeFileSync(workingCopyPath, "video");
  target.db.insert(projects).values({
    id: "project-1",
    name: "Agent 测试",
    projectPath: tempDir,
    settingsJson: "{}",
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null
  }).run();
  target.db.insert(mediaAssets).values({
    id: "video-1",
    projectId: "project-1",
    sourcePath: "/tmp/source.mp4",
    workingCopyPath,
    fileName: "source.mp4",
    fileType: "video",
    mimeType: "video/mp4",
    sizeBytes: 1,
    durationMs: 3_000,
    resolutionJson: null,
    createdAt: 1
  }).run();
  target.db.insert(transcripts).values({
    id: "transcript-1",
    projectId: "project-1",
    mediaAssetId: "video-1",
    sourceAssetId: null,
    language: "zh",
    confidence: null,
    createdAt: 1,
    updatedAt: 1
  }).run();
  target.db.insert(transcriptSegments).values([
    {
      id: "segment-1",
      transcriptId: "transcript-1",
      startMs: 0,
      endMs: 1_000,
      text: "第一句",
      confidence: null,
      position: 0
    },
    {
      id: "segment-2",
      transcriptId: "transcript-1",
      startMs: 2_000,
      endMs: 3_000,
      text: "第二句",
      confidence: null,
      position: 1
    }
  ]).run();
}
