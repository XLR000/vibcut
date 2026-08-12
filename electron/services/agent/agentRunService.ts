import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import type {
  AgentRunStatus,
  AgentStateSnapshot,
  AgentStepKey,
  GetAgentStateInput,
  StartAgentRunInput
} from "../../../src/shared/agent/types";
import type { DecideSkillPermissionInput } from "../../../src/shared/skills/types";
import type { AppDatabase } from "../../db/client";
import type { AgentRunRow } from "../../db/schema";
import type { ProviderConfigService } from "../providerConfigService";
import { ProjectService } from "../projectService";
import type { SuggestionService } from "../suggestionService";
import type { TranscriptService } from "../transcriptService";
import type { AgentRuntime } from "./agentRuntime";
import type { SkillSelector, SelectedSkill } from "../skills/skillSelector";
import type { SkillPermissionService } from "../skills/skillPermissionService";
import type { SkillExecutionService } from "../skills/skillExecutionService";
import type { SkillScriptOutputV1 } from "../skills/skillScriptContract";
import { AgentRunRepository } from "./agentRunRepository";

const DEFAULT_ANALYSIS_TIMEOUT_MS = 15 * 60 * 1_000;
export const DEFAULT_AGENT_INSTRUCTION = "整理成节奏紧凑、能直接发布的口播视频";
export const INTERRUPTED_RUN_MESSAGE = "应用已重启，Agent 分析已中断，请重试";
export interface AgentRunServiceOptions {
  database: AppDatabase;
  projectService?: Pick<ProjectService, "getProject">;
  transcriptService: TranscriptService;
  suggestionService: SuggestionService;
  providerConfigService: ProviderConfigService;
  runtime: Pick<AgentRuntime, "analyze">;
  skillSelector?: Pick<SkillSelector, "select">;
  skillPermissions?: SkillPermissionService;
  skillExecution?: Pick<SkillExecutionService, "execute">;
  now?: () => number;
  idFactory?: () => string;
  timeoutMs?: number;
}

export class AgentRunService {
  private readonly emitter = new EventEmitter();
  private readonly activeRuns = new Map<string, AbortController>();
  private readonly now: () => number;
  private readonly idFactory: () => string;
  private readonly timeoutMs: number;
  private readonly runs: AgentRunRepository;
  private readonly projects: Pick<ProjectService, "getProject">;

  constructor(private readonly options: AgentRunServiceOptions) {
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? randomUUID;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_ANALYSIS_TIMEOUT_MS;
    this.runs = new AgentRunRepository(options.database, this.idFactory);
    this.projects = options.projectService ?? new ProjectService({
      appDataDir: "",
      database: options.database
    });
    this.restoreInterruptedRuns();
  }

  onUpdated(listener: (snapshot: AgentStateSnapshot) => void): () => void {
    this.emitter.on("updated", listener);
    return () => this.emitter.off("updated", listener);
  }

  getState(input: GetAgentStateInput): AgentStateSnapshot {
    const run = this.runs.latest(input);
    return {
      ...input,
      run: run ? this.runs.toSummary(run) : null,
      suggestions: this.options.suggestionService.listSuggestions(input),
      permissionRequest: this.options.skillPermissions?.getPending(input.projectId, input.mediaAssetId) ?? null
    };
  }

  start(input: StartAgentRunInput): AgentStateSnapshot {
    const transcript = this.options.transcriptService.getMediaTranscript(input);
    if (!transcript) throw new Error("请先完成当前视频的字幕转写");
    const instruction = input.instruction.trim();
    if (!instruction) throw new Error("请输入剪辑目标");
    if ([...instruction].length > 1000) throw new Error("剪辑目标不能超过 1000 个字符");
    const selection = this.selectSkill(instruction, input.skillId);
    this.cancelActiveRunForMedia(input);

    const timestamp = this.now();
    const runId = this.idFactory();
    this.runs.create({
      id: runId,
      projectId: input.projectId,
      mediaAssetId: input.mediaAssetId,
      transcriptId: transcript.id,
      instruction,
      skillName: selection.name,
      timestamp
    });
    this.options.skillPermissions?.createInvocation({
      runId,
      projectId: input.projectId,
      mediaAssetId: input.mediaAssetId,
      selection
    });

    queueMicrotask(() => void this.execute(runId));
    return this.getState(input);
  }

  ensureDefault(input: GetAgentStateInput): AgentStateSnapshot {
    const transcript = this.options.transcriptService.getMediaTranscript(input);
    if (!transcript) return this.getState(input);
    const current = this.getState(input);
    if (current.run?.transcriptId === transcript.id) {
      const status = current.run.status;
      const reusable = status === "queued" || status === "running" || status === "awaiting_permission" || status === "succeeded"
        || status === "cancelled"
        || (status === "failed" && current.run.errorMessage !== INTERRUPTED_RUN_MESSAGE);
      if (reusable) return current;
    }
    return this.start({ ...input, instruction: DEFAULT_AGENT_INSTRUCTION });
  }

  cancel(runId: string): AgentStateSnapshot {
    const run = this.runs.require(runId);
    this.activeRuns.get(runId)?.abort();
    if (run.status === "queued" || run.status === "running" || run.status === "awaiting_permission") {
      this.finishRun(run, "cancelled", "Agent 分析已取消");
    }
    return this.getState({ projectId: run.projectId, mediaAssetId: run.mediaAssetId });
  }

  decidePermission(input: DecideSkillPermissionInput): AgentStateSnapshot {
    const permissions = this.options.skillPermissions;
    if (!permissions) throw new Error("Skill 权限服务未连接");
    const invocation = permissions.decide(input.projectId, input.invocationId, input.allow);
    const run = this.runs.require(invocation.runId);
    if (input.allow) {
      queueMicrotask(() => void this.execute(run.id));
    }
    this.emitState(run);
    return this.getState({ projectId: run.projectId, mediaAssetId: run.mediaAssetId });
  }

  private async execute(runId: string): Promise<void> {
    const run = this.runs.require(runId);
    if (run.status !== "queued") return;
    const controller = new AbortController();
    this.activeRuns.set(runId, controller);
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      this.updateRun(runId, { status: "running", errorMessage: null });
      const transcript = this.options.transcriptService.getMediaTranscript({
        projectId: run.projectId,
        mediaAssetId: run.mediaAssetId
      });
      if (!transcript) throw new Error("字幕稿已不存在，请重新转写");
      this.completeStep(run, "transcript", `已读取 ${transcript.segments.length} 个字幕片段`);

      const invocation = this.options.skillPermissions?.getForRun(run.id);
      if (invocation?.status === "blocked") {
        const actions = invocation.blockedActions.map((action) => action.label).join("、");
        throw new Error(`Skill 包含禁止动作：${actions}`);
      }
      if (invocation?.status === "awaiting_permission") {
        this.startStep(run, "skill", `等待确认 ${invocation.skillName} 的 scripts 权限`);
        this.updateRun(run.id, { status: "awaiting_permission", errorMessage: null });
        return;
      }
      const staticSkillRules = this.options.skillPermissions?.getContent(run.id) ?? "";
      let scriptOutput: SkillScriptOutputV1 | null = null;
      if (invocation?.permissionGranted) {
        if (!this.options.skillExecution) throw new Error("Skill 脚本执行服务未连接");
        scriptOutput = await this.options.skillExecution.execute({
          runId: run.id,
          instruction: run.instruction,
          transcript,
          signal: controller.signal
        });
      }
      const skillRules = [staticSkillRules, scriptOutput?.analysisContext]
        .filter((value): value is string => Boolean(value))
        .join("\n\n");
      this.completeStep(
        run,
        "skill",
        scriptOutput
          ? `${skillStepMessage(invocation?.triggerType, run.skillName)}，脚本已执行`
          : skillStepMessage(invocation?.triggerType, run.skillName)
      );
      this.startStep(run, "analysis", "正在识别停顿、重复和冗余表达");
      const cloudAiEnabled = this.projects.getProject(run.projectId).settings.cloudAiEnabled;
      const result = await this.options.runtime.analyze({
        transcript,
        instruction: run.instruction,
        cloudAiEnabled,
        skillRules,
        provider: this.options.providerConfigService.getDefaultProvider(),
        signal: controller.signal
      });
      if (controller.signal.aborted) throw new Error("Agent 分析已取消");
      this.updateRun(runId, { providerType: result.providerType });
      this.completeStep(
        run,
        "analysis",
        cloudAiEnabled
          ? `识别到 ${result.detections.length} 处可复核内容`
          : "使用本地规则（云 AI 已关闭）"
      );

      this.startStep(run, "suggestions", "正在生成风险分级和默认选择");
      const suggestions = this.options.suggestionService.replaceSuggestions({
        projectId: run.projectId,
        mediaAssetId: run.mediaAssetId,
        transcriptId: transcript.id,
        detections: result.detections
      });
      this.completeStep(
        run,
        "suggestions",
        suggestions.length > 0 ? `已生成 ${suggestions.length} 条建议` : "未发现明显可删内容"
      );
      this.finishRun(run, "succeeded", null);
    } catch (error) {
      const cancelled = controller.signal.aborted && !timedOut;
      this.finishRun(
        run,
        cancelled ? "cancelled" : "failed",
        timedOut ? "Agent 分析超过 15 分钟，请重试" : getErrorMessage(error)
      );
    } finally {
      clearTimeout(timeout);
      this.activeRuns.delete(runId);
    }
  }

  private startStep(run: AgentRunRow, key: AgentStepKey, message: string): void {
    this.runs.startStep(run.id, key, message, this.now());
    this.emitState(run);
  }

  private completeStep(run: AgentRunRow, key: AgentStepKey, message: string): void {
    this.runs.completeStep(run.id, key, message, this.now());
    this.emitState(run);
  }

  private finishRun(
    run: AgentRunRow,
    status: Extract<AgentRunStatus, "succeeded" | "failed" | "cancelled">,
    errorMessage: string | null
  ): void {
    this.runs.finish(run.id, status, errorMessage, this.now());
    this.options.skillPermissions?.completeRun(
      run.id,
      status === "succeeded" ? "succeeded" : status === "cancelled" ? "cancelled" : "failed"
    );
    this.emitState(run);
  }

  private updateRun(
    runId: string,
    values: Partial<Pick<AgentRunRow, "status" | "errorMessage" | "providerType">>
  ): void {
    this.emitState(this.runs.update(runId, values, this.now()));
  }

  private cancelActiveRunForMedia(input: GetAgentStateInput): void {
    this.runs.activeForMedia(input).forEach((run) => this.cancel(run.id));
  }

  private selectSkill(instruction: string, explicitSkillId?: string): SelectedSkill {
    return this.options.skillSelector?.select(instruction, explicitSkillId) ?? {
      packageId: null,
      name: "内置口播粗剪",
      content: "",
      triggerType: "builtin",
      hasScripts: false,
      permissions: [],
      fileAccesses: [],
      blockedActions: []
    };
  }

  private restoreInterruptedRuns(): void {
    const interrupted = this.runs.listByStatus(["queued", "running"]);
    interrupted.forEach((run) =>
      this.finishRun(run, "failed", INTERRUPTED_RUN_MESSAGE)
    );
    const awaiting = this.runs.listByStatus(["awaiting_permission"]);
    awaiting.forEach((run) => {
      const invocation = this.options.skillPermissions?.getForRun(run.id);
      if (invocation?.status === "awaiting_permission") return;
      this.finishRun(run, "failed", INTERRUPTED_RUN_MESSAGE);
    });
  }

  private emitState(run: Pick<AgentRunRow, "projectId" | "mediaAssetId">): void {
    this.emitter.emit("updated", this.getState(run));
  }
}

function skillStepMessage(triggerType: string | undefined, skillName: string): string {
  if (triggerType === "explicit") return `按用户指定使用 ${skillName}`;
  if (triggerType === "automatic") return `根据任务自动选择 ${skillName}`;
  return `使用 ${skillName}`;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Agent 分析失败";
}
