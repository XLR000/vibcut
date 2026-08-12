import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type {
  AgentRunStatus,
  AgentRunSummary,
  AgentStepKey,
  GetAgentStateInput
} from "../../../src/shared/agent/types";
import type { AppDatabase } from "../../db/client";
import {
  agentRuns,
  agentRunSteps,
  skillInvocations,
  type AgentRunRow
} from "../../db/schema";

const STEP_DEFINITIONS: Array<{ key: AgentStepKey; label: string }> = [
  { key: "transcript", label: "转写就绪" },
  { key: "skill", label: "选择 Skill" },
  { key: "analysis", label: "分析字幕" },
  { key: "suggestions", label: "生成剪辑建议" }
];
const TERMINAL_RUN_STATUSES = ["succeeded", "failed", "cancelled"] as const;
const NONTERMINAL_INVOCATION_STATUSES = ["awaiting_permission", "running"] as const;

export class AgentRunRepository {
  constructor(
    private readonly database: AppDatabase,
    private readonly idFactory: () => string
  ) {}

  create(input: {
    id: string;
    projectId: string;
    mediaAssetId: string;
    transcriptId: string;
    instruction: string;
    skillName: string;
    timestamp: number;
  }): void {
    this.database.db.transaction((transaction) => {
      transaction.insert(agentRuns).values({
        id: input.id,
        projectId: input.projectId,
        mediaAssetId: input.mediaAssetId,
        transcriptId: input.transcriptId,
        instruction: input.instruction,
        providerType: null,
        skillName: input.skillName,
        status: "queued",
        errorMessage: null,
        createdAt: input.timestamp,
        updatedAt: input.timestamp,
        completedAt: null
      }).run();
      STEP_DEFINITIONS.forEach((step, position) => {
        transaction.insert(agentRunSteps).values({
          id: this.idFactory(),
          runId: input.id,
          key: step.key,
          label: step.label,
          status: "queued",
          message: "等待执行",
          position,
          startedAt: null,
          endedAt: null,
          createdAt: input.timestamp,
          updatedAt: input.timestamp
        }).run();
      });
    });
  }

  latest(input: GetAgentStateInput): AgentRunRow | undefined {
    return this.database.db.select().from(agentRuns).where(and(
      eq(agentRuns.projectId, input.projectId),
      eq(agentRuns.mediaAssetId, input.mediaAssetId)
    )).orderBy(desc(agentRuns.updatedAt)).get();
  }

  require(runId: string): AgentRunRow {
    const run = this.database.db.select().from(agentRuns).where(eq(agentRuns.id, runId)).get();
    if (!run) throw new Error("Agent 任务不存在");
    return run;
  }

  listByStatus(statuses: AgentRunStatus[]): AgentRunRow[] {
    return this.database.db.select().from(agentRuns).where(inArray(agentRuns.status, statuses)).all();
  }

  activeForMedia(input: GetAgentStateInput): AgentRunRow[] {
    return this.database.db.select().from(agentRuns).where(and(
      eq(agentRuns.projectId, input.projectId),
      eq(agentRuns.mediaAssetId, input.mediaAssetId),
      inArray(agentRuns.status, ["queued", "running", "awaiting_permission"])
    )).all();
  }

  update(
    runId: string,
    values: Partial<Pick<AgentRunRow, "status" | "errorMessage" | "providerType">>,
    timestamp: number
  ): AgentRunRow {
    this.database.db.update(agentRuns).set({ ...values, updatedAt: timestamp })
      .where(eq(agentRuns.id, runId)).run();
    return this.require(runId);
  }

  startStep(runId: string, key: AgentStepKey, message: string, timestamp: number): void {
    this.database.db.update(agentRunSteps).set({
      status: "running",
      message,
      startedAt: timestamp,
      updatedAt: timestamp
    }).where(and(eq(agentRunSteps.runId, runId), eq(agentRunSteps.key, key))).run();
  }

  completeStep(runId: string, key: AgentStepKey, message: string, timestamp: number): void {
    const step = this.database.db.select().from(agentRunSteps)
      .where(and(eq(agentRunSteps.runId, runId), eq(agentRunSteps.key, key))).get();
    this.database.db.update(agentRunSteps).set({
      status: "succeeded",
      message,
      startedAt: step?.startedAt ?? timestamp,
      endedAt: timestamp,
      updatedAt: timestamp
    }).where(and(eq(agentRunSteps.runId, runId), eq(agentRunSteps.key, key))).run();
  }

  finish(
    runId: string,
    status: Extract<AgentRunStatus, "succeeded" | "failed" | "cancelled">,
    errorMessage: string | null,
    timestamp: number
  ): void {
    this.database.db.transaction((transaction) => {
      transaction.update(agentRuns).set({
        status,
        errorMessage,
        updatedAt: timestamp,
        completedAt: timestamp
      }).where(eq(agentRuns.id, runId)).run();
      transaction.update(agentRunSteps).set({
        status,
        message: errorMessage ?? "执行完成",
        endedAt: timestamp,
        updatedAt: timestamp
      }).where(and(
        eq(agentRunSteps.runId, runId),
        inArray(agentRunSteps.status, ["queued", "running"])
      )).run();
      transaction.update(skillInvocations).set({
        status,
        updatedAt: timestamp,
        endedAt: timestamp
      }).where(and(
        eq(skillInvocations.runId, runId),
        inArray(skillInvocations.status, NONTERMINAL_INVOCATION_STATUSES)
      )).run();
    });
  }

  reconcileTerminalInvocations(timestamp: number): void {
    const orphaned = this.database.db.select({
      runId: agentRuns.id,
      status: agentRuns.status
    }).from(agentRuns).innerJoin(
      skillInvocations,
      eq(skillInvocations.runId, agentRuns.id)
    ).where(and(
      inArray(agentRuns.status, TERMINAL_RUN_STATUSES),
      inArray(skillInvocations.status, NONTERMINAL_INVOCATION_STATUSES)
    )).all();
    if (orphaned.length === 0) return;

    this.database.db.transaction((transaction) => {
      orphaned.forEach(({ runId, status }) => {
        transaction.update(skillInvocations).set({
          status: toInvocationTerminalStatus(status),
          updatedAt: timestamp,
          endedAt: timestamp
        }).where(and(
          eq(skillInvocations.runId, runId),
          inArray(skillInvocations.status, NONTERMINAL_INVOCATION_STATUSES)
        )).run();
      });
    });
  }

  toSummary(run: AgentRunRow): AgentRunSummary {
    const steps = this.database.db.select().from(agentRunSteps)
      .where(eq(agentRunSteps.runId, run.id))
      .orderBy(asc(agentRunSteps.position)).all();
    return { ...run, steps };
  }
}

function toInvocationTerminalStatus(
  status: AgentRunStatus
): Extract<AgentRunStatus, "succeeded" | "failed" | "cancelled"> {
  if (status === "succeeded" || status === "failed" || status === "cancelled") return status;
  throw new Error("Agent 终态不一致");
}
