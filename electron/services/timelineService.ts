import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type {
  AdjustClipBoundaryInput,
  ApplySuggestionsInput,
  DeleteTimelineClipInput,
  GetTimelineInput,
  TimelineHistoryInput,
  TimelineSummary
} from "../../src/shared/timeline/types";
import type { AppDatabase } from "../db/client";
import { clipSuggestions, mediaAssets } from "../db/schema";
import type { TranscriptService } from "./transcriptService";
import { EditDecisionService } from "./editDecisionService";
import { projectSubtitleCues, reflowTimelineClips } from "./timelineProjection";
import { TimelineRepository } from "./timelineRepository";
import { SubtitleTrackService } from "./subtitleTrackService";

export class TimelineService {
  private readonly activeApplies = new Map<string, AbortController>();
  private readonly repository: TimelineRepository;
  private readonly subtitleTrackService: SubtitleTrackService;

  constructor(
    private readonly database: AppDatabase,
    private readonly transcriptService: TranscriptService,
    private readonly editDecisionService = new EditDecisionService(),
    now: () => number = Date.now,
    private readonly idFactory: () => string = randomUUID,
    subtitleTrackService?: SubtitleTrackService
  ) {
    this.repository = new TimelineRepository(database, now, idFactory);
    this.subtitleTrackService = subtitleTrackService ?? new SubtitleTrackService(database, now, idFactory);
  }

  getState(input: GetTimelineInput): TimelineSummary | null {
    const timeline = this.repository.find(input.projectId, input.mediaAssetId);
    return timeline ? this.toSummary(timeline) : null;
  }

  async applySuggestions(input: ApplySuggestionsInput): Promise<TimelineSummary> {
    const key = applyKey(input);
    this.activeApplies.get(key)?.abort();
    const controller = new AbortController();
    this.activeApplies.set(key, controller);
    try {
      await immediate();
      ensureActive(controller);
      const asset = this.database.db.select().from(mediaAssets).where(and(
        eq(mediaAssets.id, input.mediaAssetId),
        eq(mediaAssets.projectId, input.projectId)
      )).get();
      if (!asset || asset.fileType !== "video" || !asset.durationMs) {
        throw new Error("视频素材或时长无效，无法应用剪辑建议");
      }
      const ids = [...new Set(input.selectedSuggestionIds)];
      const suggestions = ids.length === 0 ? [] : this.database.db.select().from(clipSuggestions)
        .where(and(
          eq(clipSuggestions.projectId, input.projectId),
          eq(clipSuggestions.mediaAssetId, input.mediaAssetId),
          inArray(clipSuggestions.id, ids)
        )).all().map((row) => ({ ...row, selected: row.selected === 1 }));
      if (suggestions.length !== ids.length) throw new Error("部分剪辑建议不存在或不属于当前项目");
      const existing = this.repository.find(input.projectId, input.mediaAssetId);
      const timelineId = existing?.id ?? this.idFactory();
      const baselineClips = existing ? undefined : this.editDecisionService.createClips({
        timelineId,
        sourceAssetId: asset.id,
        durationMs: asset.durationMs,
        suggestions: []
      });
      const clips = this.editDecisionService.createClips({
        timelineId,
        sourceAssetId: asset.id,
        durationMs: asset.durationMs,
        suggestions
      });
      await immediate();
      ensureActive(controller);
      const timeline = this.repository.commit({
        timeline: existing,
        projectId: input.projectId,
        mediaAssetId: input.mediaAssetId,
        sourceDurationMs: asset.durationMs,
        baselineClips,
        clips,
        operation: "apply_suggestions"
      });
      return this.toSummary(timeline);
    } finally {
      if (this.activeApplies.get(key) === controller) this.activeApplies.delete(key);
    }
  }

  cancelApply(input: GetTimelineInput): boolean {
    const controller = this.activeApplies.get(applyKey(input));
    controller?.abort();
    return Boolean(controller);
  }

  adjustBoundary(input: AdjustClipBoundaryInput): TimelineSummary {
    if (input.deltaMs === 0 || input.deltaMs % 100 !== 0) {
      throw new Error("片段边界必须按 0.1 秒精度调整");
    }
    const timeline = this.repository.requireOwned(input.projectId, input.timelineId);
    const clips = this.repository.listClips(timeline.id);
    const index = clips.findIndex((clip) => clip.id === input.clipId);
    if (index < 0) throw new Error("时间线片段不存在");
    const clip = clips[index];
    const previousEnd = clips[index - 1]?.sourceEndMs ?? 0;
    const nextStart = clips[index + 1]?.sourceStartMs ?? timeline.sourceDurationMs;
    const adjusted = input.edge === "start"
      ? { ...clip, sourceStartMs: clamp(clip.sourceStartMs + input.deltaMs, previousEnd, clip.sourceEndMs - 100) }
      : { ...clip, sourceEndMs: clamp(clip.sourceEndMs + input.deltaMs, clip.sourceStartMs + 100, nextStart) };
    if (adjusted.sourceStartMs === clip.sourceStartMs && adjusted.sourceEndMs === clip.sourceEndMs) {
      throw new Error("片段边界已到可调整范围");
    }
    clips[index] = adjusted;
    return this.toSummary(this.repository.commit({
      timeline,
      projectId: timeline.projectId,
      mediaAssetId: timeline.mediaAssetId,
      sourceDurationMs: timeline.sourceDurationMs,
      clips: reflowTimelineClips(clips),
      operation: "adjust_boundary"
    }));
  }

  deleteClip(input: DeleteTimelineClipInput): TimelineSummary {
    const timeline = this.repository.requireOwned(input.projectId, input.timelineId);
    const clips = this.repository.listClips(timeline.id);
    if (!clips.some((clip) => clip.id === input.clipId)) throw new Error("时间线片段不存在");
    return this.toSummary(this.repository.commit({
      timeline,
      projectId: timeline.projectId,
      mediaAssetId: timeline.mediaAssetId,
      sourceDurationMs: timeline.sourceDurationMs,
      clips: reflowTimelineClips(clips.filter((clip) => clip.id !== input.clipId)),
      operation: "delete_clip"
    }));
  }

  undo(input: TimelineHistoryInput): TimelineSummary {
    return this.toSummary(this.repository.move(input.projectId, input.timelineId, "undo"));
  }

  redo(input: TimelineHistoryInput): TimelineSummary {
    return this.toSummary(this.repository.move(input.projectId, input.timelineId, "redo"));
  }

  private toSummary(timeline: ReturnType<TimelineRepository["requireOwned"]>): TimelineSummary {
    const clips = this.repository.listClips(timeline.id);
    const context = {
      projectId: timeline.projectId,
      mediaAssetId: timeline.mediaAssetId
    };
    const transcript = this.transcriptService.getMediaTranscript(context);
    const subtitleTrack = transcript ? this.subtitleTrackService.getState(context) : null;
    return {
      id: timeline.id,
      projectId: timeline.projectId,
      mediaAssetId: timeline.mediaAssetId,
      sourceDurationMs: timeline.sourceDurationMs,
      outputDurationMs: clips.at(-1)?.outputEndMs ?? 0,
      currentVersionId: timeline.currentVersionId ?? "",
      clips,
      subtitles: subtitleTrack?.enabled ? projectSubtitleCues(clips, subtitleTrack.cues) : [],
      ...this.repository.historyFlags(timeline),
      updatedAt: timeline.updatedAt
    };
  }
}

function ensureActive(controller: AbortController): void {
  if (controller.signal.aborted) throw new Error("时间线应用已取消");
}

function immediate(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function applyKey(input: GetTimelineInput): string {
  return `${input.projectId}:${input.mediaAssetId}`;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
