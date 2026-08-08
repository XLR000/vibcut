import { useMemo, useState } from "react";
import { Check, Play, Trash2, X } from "lucide-react";
import type {
  ClipSuggestionSummary,
  SuggestionAction,
  SuggestionRiskLevel
} from "../../shared/agent/types";
import { formatTime } from "../../shared/time/formatTime";
import { useAgentStore } from "../agent/agentStore";
import { useTimelineStore } from "../timeline/timelineStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";

const FILTERS: Array<{ value: "all" | SuggestionRiskLevel; label: string }> = [
  { value: "all", label: "全部" },
  { value: "low", label: "低风险" },
  { value: "medium", label: "中风险" },
  { value: "high", label: "高风险" }
];

export function SuggestionList() {
  const [filter, setFilter] = useState<"all" | SuggestionRiskLevel>("all");
  const {
    acceptLowRisk,
    deleteSuggestion,
    errorMessage: agentError,
    mediaAssetId,
    projectId,
    run,
    suggestions,
    updateSuggestion
  } = useAgentStore();
  const {
    apply,
    cancelApply,
    errorMessage: timelineError,
    status: timelineStatus
  } = useTimelineEditorStore();
  const requestPlayback = useTimelineStore((state) => state.requestPlayback);
  const timelineBusy = timelineStatus === "applying" || timelineStatus === "saving";
  const pendingCount = suggestions.filter((item) => item.status === "pending").length;
  const visibleSuggestions = useMemo(
    () => filter === "all" ? suggestions : suggestions.filter((item) => item.riskLevel === filter),
    [filter, suggestions]
  );

  return (
    <section className="suggestion-review" aria-label="剪辑建议">
      <header>
        <div>
          <p className="eyebrow">Agent 建议</p>
          <h2>
            {suggestions.length === 0
              ? "剪辑建议"
              : pendingCount > 0
                ? `${pendingCount} 条待复核`
                : `${suggestions.length} 条建议已复核`}
          </h2>
        </div>
        <div className="suggestion-actions">
          <div className="segmented-control" aria-label="风险筛选">
            {FILTERS.map((item) => (
              <button
                aria-pressed={filter === item.value}
                className={filter === item.value ? "is-active" : undefined}
                key={item.value}
                onClick={() => setFilter(item.value)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            className="secondary-button"
            disabled={!projectId || !mediaAssetId || !suggestions.some((item) => item.riskLevel === "low")}
            onClick={() => projectId && mediaAssetId && void acceptLowRisk(projectId, mediaAssetId)}
            type="button"
          >
            全部接受低风险
          </button>
          {timelineStatus === "applying" ? (
            <button className="secondary-button" onClick={() => void cancelApply()} type="button">
              取消应用
            </button>
          ) : null}
          <button
            className="primary-button"
            disabled={!projectId || !mediaAssetId || timelineBusy}
            onClick={() => {
              if (!projectId || !mediaAssetId) return;
              const selectedIds = suggestions.filter((item) => item.selected).map((item) => item.id);
              if (
                selectedIds.length === 0 &&
                !window.confirm("当前未选择剪辑建议，仍要生成未删减的时间线吗？")
              ) return;
              void apply(projectId, mediaAssetId, selectedIds);
            }}
            type="button"
          >
            {timelineStatus === "applying"
              ? "应用中"
              : timelineStatus === "saving"
                ? "保存中"
                : "应用到时间线"}
          </button>
        </div>
      </header>
      <div className="suggestion-list">
        {visibleSuggestions.map((suggestion) => (
          <SuggestionItem
            key={suggestion.id}
            onDelete={() => projectId && void deleteSuggestion(projectId, suggestion.id)}
            onPlay={() => requestPlayback(
              suggestion.startMs / 1_000,
              suggestion.endMs / 1_000
            )}
            onUpdate={(changes) => projectId && void updateSuggestion({
              projectId,
              suggestionId: suggestion.id,
              ...changes
            })}
            suggestion={suggestion}
          />
        ))}
        {visibleSuggestions.length === 0 ? (
          <p className="suggestion-empty">
            {run?.status === "running" || run?.status === "queued" || run?.status === "awaiting_permission"
              ? "Agent 正在分析字幕并生成建议。"
              : run?.status === "succeeded"
                ? "未发现当前筛选条件下的可删内容。"
                : "完成字幕后运行分析，建议会在这里出现。"}
          </p>
        ) : null}
      </div>
      {agentError || timelineError ? (
        <p className="agent-error">{agentError ?? timelineError}</p>
      ) : null}
    </section>
  );
}

function SuggestionItem({
  suggestion,
  onDelete,
  onPlay,
  onUpdate
}: {
  suggestion: ClipSuggestionSummary;
  onDelete: () => void;
  onPlay: () => void;
  onUpdate: (changes: { action?: SuggestionAction; selected?: boolean; status?: "accepted" | "rejected" | "pending" }) => void;
}) {
  return (
    <article className={`suggestion-item risk-${suggestion.riskLevel} status-${suggestion.status}`}>
      <input
        aria-label={`选择建议：${suggestion.originalText}`}
        checked={suggestion.selected}
        onChange={(event) => onUpdate({ selected: event.currentTarget.checked, status: "pending" })}
        type="checkbox"
      />
      <div className="suggestion-copy">
        <div className="suggestion-meta">
          <span className="risk-label">{riskLabel(suggestion.riskLevel)}</span>
          {suggestion.status !== "pending" ? (
            <span className={`suggestion-status ${suggestion.status}`}>
              {suggestion.status === "accepted" ? "已接受" : "已拒绝"}
            </span>
          ) : null}
          <time>{`${formatTime(suggestion.startMs / 1_000)}–${formatTime(suggestion.endMs / 1_000)}`}</time>
          <select
            aria-label={`建议动作：${suggestion.originalText}`}
            onChange={(event) => onUpdate({ action: event.currentTarget.value as SuggestionAction })}
            value={suggestion.action}
          >
            <option value="remove_pause">删除停顿</option>
            <option value="remove_repetition">删除重复</option>
            <option value="remove_filler">删除语气词</option>
            <option value="remove_phrase">删除表达</option>
          </select>
        </div>
        <strong title={suggestion.originalText}>{suggestion.originalText}</strong>
        <p title={suggestion.reason}>{suggestion.reason}</p>
      </div>
      <div className="suggestion-item-actions">
        <button className="icon-button" onClick={onPlay} title="播放片段" type="button">
          <Play aria-hidden="true" size={15} />
          <span className="sr-only">播放片段</span>
        </button>
        <button className="icon-button" onClick={() => onUpdate({ status: "accepted" })} title="接受建议" type="button">
          <Check aria-hidden="true" size={15} />
          <span className="sr-only">接受建议</span>
        </button>
        <button className="icon-button" onClick={() => onUpdate({ status: "rejected" })} title="拒绝建议" type="button">
          <X aria-hidden="true" size={15} />
          <span className="sr-only">拒绝建议</span>
        </button>
        <button className="icon-button" onClick={onDelete} title="删除建议" type="button">
          <Trash2 aria-hidden="true" size={15} />
          <span className="sr-only">删除建议</span>
        </button>
      </div>
    </article>
  );
}

function riskLabel(riskLevel: SuggestionRiskLevel): string {
  if (riskLevel === "high") return "高风险";
  if (riskLevel === "medium") return "中风险";
  return "低风险";
}
