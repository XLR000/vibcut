import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type {
  ClipSuggestionSummary,
  DeleteSuggestionInput,
  GetAgentStateInput,
  UpdateSuggestionInput
} from "../../src/shared/agent/types";
import type { AppDatabase } from "../db/client";
import {
  analysisResults,
  clipSuggestions,
  type ClipSuggestionRow
} from "../db/schema";
import type { TalkingHeadDetection } from "./skills/builtinTalkingHeadSkill";

export class SuggestionService {
  constructor(
    private readonly database: AppDatabase,
    private readonly now: () => number = Date.now,
    private readonly idFactory: () => string = randomUUID
  ) {}

  replaceSuggestions(input: {
    projectId: string;
    mediaAssetId: string;
    transcriptId: string;
    detections: TalkingHeadDetection[];
  }): ClipSuggestionSummary[] {
    const timestamp = this.now();
    const rows = input.detections.map((detection) => {
      const analysisResultId = this.idFactory();
      return {
        analysis: {
          id: analysisResultId,
          projectId: input.projectId,
          mediaAssetId: input.mediaAssetId,
          transcriptId: input.transcriptId,
          kind: detection.kind,
          startMs: detection.startMs,
          endMs: detection.endMs,
          text: detection.text,
          confidence: Math.round(detection.confidence * 10_000),
          metadataJson: JSON.stringify(detection.metadata),
          createdAt: timestamp,
          updatedAt: timestamp
        },
        suggestion: {
          id: this.idFactory(),
          projectId: input.projectId,
          mediaAssetId: input.mediaAssetId,
          analysisResultId,
          startMs: detection.startMs,
          endMs: detection.endMs,
          originalText: detection.text,
          action: detection.action,
          reason: detection.reason,
          riskLevel: detection.riskLevel,
          selected: detection.selected ? 1 : 0,
          status: "pending" as const,
          createdAt: timestamp,
          updatedAt: timestamp
        }
      };
    });

    this.database.db.transaction((transaction) => {
      transaction.delete(clipSuggestions)
        .where(
          and(
            eq(clipSuggestions.projectId, input.projectId),
            eq(clipSuggestions.mediaAssetId, input.mediaAssetId)
          )
        ).run();
      transaction.delete(analysisResults)
        .where(
          and(
            eq(analysisResults.projectId, input.projectId),
            eq(analysisResults.mediaAssetId, input.mediaAssetId)
          )
        ).run();
      for (const row of rows) {
        transaction.insert(analysisResults).values(row.analysis).run();
        transaction.insert(clipSuggestions).values(row.suggestion).run();
      }
    });

    return this.listSuggestions(input);
  }

  listSuggestions(input: GetAgentStateInput): ClipSuggestionSummary[] {
    return this.database.db.select().from(clipSuggestions)
      .where(
        and(
          eq(clipSuggestions.projectId, input.projectId),
          eq(clipSuggestions.mediaAssetId, input.mediaAssetId)
        )
      )
      .orderBy(asc(clipSuggestions.startMs), asc(clipSuggestions.createdAt))
      .all()
      .map(toSummary);
  }

  updateSuggestion(input: UpdateSuggestionInput): ClipSuggestionSummary {
    const existing = this.requireSuggestion(input.projectId, input.suggestionId);
    const selected = input.status === "accepted"
      ? 1
      : input.status === "rejected"
        ? 0
        : input.selected === undefined
          ? existing.selected
          : input.selected ? 1 : 0;
    this.database.db.update(clipSuggestions).set({
      action: input.action ?? existing.action,
      selected,
      status: input.status ?? existing.status,
      updatedAt: this.now()
    }).where(eq(clipSuggestions.id, existing.id)).run();
    return toSummary(this.requireSuggestion(input.projectId, input.suggestionId));
  }

  deleteSuggestion(input: DeleteSuggestionInput): void {
    const existing = this.requireSuggestion(input.projectId, input.suggestionId);
    this.database.db.transaction((transaction) => {
      transaction.delete(clipSuggestions)
        .where(eq(clipSuggestions.id, existing.id)).run();
      if (existing.analysisResultId) {
        transaction.delete(analysisResults)
          .where(eq(analysisResults.id, existing.analysisResultId)).run();
      }
    });
  }

  acceptLowRisk(input: GetAgentStateInput): ClipSuggestionSummary[] {
    this.database.db.update(clipSuggestions).set({
      selected: 1,
      status: "accepted",
      updatedAt: this.now()
    }).where(
      and(
        eq(clipSuggestions.projectId, input.projectId),
        eq(clipSuggestions.mediaAssetId, input.mediaAssetId),
        eq(clipSuggestions.riskLevel, "low")
      )
    ).run();
    return this.listSuggestions(input);
  }

  private requireSuggestion(projectId: string, suggestionId: string): ClipSuggestionRow {
    const suggestion = this.database.db.select().from(clipSuggestions)
      .where(
        and(
          eq(clipSuggestions.id, suggestionId),
          eq(clipSuggestions.projectId, projectId)
        )
      ).get();
    if (!suggestion) throw new Error("剪辑建议不存在");
    return suggestion;
  }
}

function toSummary(row: ClipSuggestionRow): ClipSuggestionSummary {
  return {
    ...row,
    selected: row.selected === 1
  };
}
