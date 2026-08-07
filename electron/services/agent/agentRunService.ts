import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type {
  AgentRunStatus,
  AgentRunStepSummary,
  AgentRunSummary,
  AgentStateSnapshot,
  AgentStepKey,
  GetAgentStateInput,
  StartAgentRunInput
} from "../../../src/shared/agent/types";
import type { AppDatabase } from "../../db/client";
import {
  agentRuns,
  agentRunSteps,
  type AgentRunRow,
  type AgentRunStepRow
} from "../../db/schema";
import type { ProviderConfigService } from "../providerConfigService";
import type { SuggestionService } from "../suggestionService";
import type { TranscriptService } from "../transcriptService";
import type { AgentRuntime } from "./agentRuntime";

const DEFAULT_ANALYSIS_TIMEOUT_MS = 15 * 60 * 1_000;
export const DEFAULT_AGENT_INSTRUCTION = "整理成节奏紧凑、能直接发布的口播视频";
export const INTERRUPTED_RUN_MESSAGE = "应用已重启，Agent 分析已中断，请重试";
const STEP_DEFINITIONS: Array<{ key: AgentStepKey; label: string }> = [
  { key: "transcript", label: "转写就绪" },
  { key: "skill", label: "选择 Skill" },
  { key: "analysis", label: "分析字幕" },
  { key: "suggestions", label: "生成剪辑建议" }
];

export interface AgentRunServiceOptions {
  database: AppDatabase;
  transcriptService: TranscriptService;
  suggestionService: SuggestionService;
  providerConfigService: ProviderConfigService;
  runtime: Pick<AgentRuntime, "analyze">;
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

  constructor(private readonly options: AgentRunServiceOptions) {
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? randomUUID;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_ANALYSIS_TIMEOUT_MS;
    this.restoreInterruptedRuns();
  }

  onUpdated(listener: (snapshot: AgentStateSnapshot) => void): () => void {
    this.emitter.on("updated", listener);
    return () => this.emitter.off("updated", listener);
  }

  getState(input: GetAgentStateInput): AgentStateSnapshot {
    const run = this.options.database.db.select().from(agentRuns)
      .where(
        and(
          eq(agentRuns.projectId, input.projectId),
          eq(agentRuns.mediaAssetId, input.mediaAssetId)
        )
      )
      .orderBy(desc(agentRuns.updatedAt))
      .get();
    return {
      ...input,
      run: run ? this.toRunSummary(run) : null,
      suggestions: this.options.suggestionService.listSuggestions(input)
    };
  }

  start(input: StartAgentRunInput): AgentStateSnapshot {
    const transcript = this.options.transcriptService.getMediaTranscript(input);
    if (!transcript) throw new Error("请先完成当前视频的字幕转写");
    const instruction = input.instruction.trim();
    if (!instruction) throw new Error("请输入剪辑目标");
    if ([...instruction].length > 500) throw new Error("剪辑目标不能超过 500 个字符");
    this.cancelActiveRunForMedia(input);

    const timestamp = this.now();
    const runId = this.idFactory();
    this.options.database.db.transaction((transaction) => {
      transaction.insert(agentRuns).values({
        id: runId,
        projectId: input.projectId,
        mediaAssetId: input.mediaAssetId,
        transcriptId: transcript.id,
        instruction,
        providerType: null,
        skillName: "内置口播粗剪",
        status: "queued",
        errorMessage: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        completedAt: null
      }).run();
      STEP_DEFINITIONS.forEach((step, position) => {
        transaction.insert(agentRunSteps).values({
          id: this.idFactory(),
          runId,
          key: step.key,
          label: step.label,
          status: "queued",
          message: "等待执行",
          position,
          startedAt: null,
          endedAt: null,
          createdAt: timestamp,
          updatedAt: timestamp
        }).run();
      });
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
      const reusable = status === "queued" || status === "running" || status === "succeeded"
        || status === "cancelled"
        || (status === "failed" && current.run.errorMessage !== INTERRUPTED_RUN_MESSAGE);
      if (reusable) return current;
    }
    return this.start({ ...input, instruction: DEFAULT_AGENT_INSTRUCTION });
  }

  cancel(runId: string): AgentStateSnapshot {
    const run = this.requireRun(runId);
    this.activeRuns.get(runId)?.abort();
    if (run.status === "queued" || run.status === "running") {
      this.finishRun(run, "cancelled", "Agent 分析已取消");
    }
    return this.getState({ projectId: run.projectId, mediaAssetId: run.mediaAssetId });
  }

  private async execute(runId: string): Promise<void> {
    const run = this.requireRun(runId);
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

      this.completeStep(run, "skill", "使用内置口播粗剪 Skill");
      this.startStep(run, "analysis", "正在识别停顿、重复和冗余表达");
      const result = await this.options.runtime.analyze({
        transcript,
        instruction: run.instruction,
        provider: this.options.providerConfigService.getDefaultProvider(),
        signal: controller.signal
      });
      if (controller.signal.aborted) throw new Error("Agent 分析已取消");
      this.updateRun(runId, { providerType: result.providerType });
      this.completeStep(run, "analysis", `识别到 ${result.detections.length} 处可复核内容`);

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
    const timestamp = this.now();
    this.options.database.db.update(agentRunSteps).set({
      status: "running",
      message,
      startedAt: timestamp,
      updatedAt: timestamp
    }).where(and(eq(agentRunSteps.runId, run.id), eq(agentRunSteps.key, key))).run();
    this.emitState(run);
  }

  private completeStep(run: AgentRunRow, key: AgentStepKey, message: string): void {
    const step = this.options.database.db.select().from(agentRunSteps)
      .where(and(eq(agentRunSteps.runId, run.id), eq(agentRunSteps.key, key))).get();
    const timestamp = this.now();
    this.options.database.db.update(agentRunSteps).set({
      status: "succeeded",
      message,
      startedAt: step?.startedAt ?? timestamp,
      endedAt: timestamp,
      updatedAt: timestamp
    }).where(and(eq(agentRunSteps.runId, run.id), eq(agentRunSteps.key, key))).run();
    this.emitState(run);
  }

  private finishRun(
    run: AgentRunRow,
    status: Extract<AgentRunStatus, "succeeded" | "failed" | "cancelled">,
    errorMessage: string | null
  ): void {
    const timestamp = this.now();
    this.options.database.db.transaction((transaction) => {
      transaction.update(agentRuns).set({
        status,
        errorMessage,
        updatedAt: timestamp,
        completedAt: timestamp
      }).where(eq(agentRuns.id, run.id)).run();
      transaction.update(agentRunSteps).set({
        status,
        message: errorMessage ?? "执行完成",
        endedAt: timestamp,
        updatedAt: timestamp
      }).where(
        and(
          eq(agentRunSteps.runId, run.id),
          inArray(agentRunSteps.status, ["queued", "running"])
        )
      ).run();
    });
    this.emitState(run);
  }

  private updateRun(
    runId: string,
    values: Partial<Pick<AgentRunRow, "status" | "errorMessage" | "providerType">>
  ): void {
    this.options.database.db.update(agentRuns).set({ ...values, updatedAt: this.now() })
      .where(eq(agentRuns.id, runId)).run();
    this.emitState(this.requireRun(runId));
  }

  private cancelActiveRunForMedia(input: GetAgentStateInput): void {
    const active = this.options.database.db.select().from(agentRuns).where(
      and(
        eq(agentRuns.projectId, input.projectId),
        eq(agentRuns.mediaAssetId, input.mediaAssetId),
        inArray(agentRuns.status, ["queued", "running"])
      )
    ).all();
    active.forEach((run) => this.cancel(run.id));
  }

  private restoreInterruptedRuns(): void {
    const interrupted = this.options.database.db.select().from(agentRuns)
      .where(inArray(agentRuns.status, ["queued", "running"])).all();
    interrupted.forEach((run) =>
      this.finishRun(run, "failed", INTERRUPTED_RUN_MESSAGE)
    );
  }

  private requireRun(runId: string): AgentRunRow {
    const run = this.options.database.db.select().from(agentRuns)
      .where(eq(agentRuns.id, runId)).get();
    if (!run) throw new Error("Agent 任务不存在");
    return run;
  }

  private toRunSummary(run: AgentRunRow): AgentRunSummary {
    const steps = this.options.database.db.select().from(agentRunSteps)
      .where(eq(agentRunSteps.runId, run.id))
      .orderBy(asc(agentRunSteps.position)).all()
      .map(toStepSummary);
    return { ...run, steps };
  }

  private emitState(run: Pick<AgentRunRow, "projectId" | "mediaAssetId">): void {
    this.emitter.emit("updated", this.getState(run));
  }
}

function toStepSummary(step: AgentRunStepRow): AgentRunStepSummary {
  return step;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Agent 分析失败";
}
