import { useEffect, useState } from "react";
import { Eye, EyeOff, RotateCcw } from "lucide-react";
import { formatTime } from "../../shared/time/formatTime";
import type { SubtitleCueSummary } from "../../shared/subtitles/types";
import { useAgentStore } from "../agent/agentStore";
import { useSubtitleTrackStore } from "./subtitleTrackStore";

export function SubtitleEditor() {
  const track = useSubtitleTrackStore((state) => state.track);
  const status = useSubtitleTrackStore((state) => state.status);
  const errorMessage = useSubtitleTrackStore((state) => state.errorMessage);
  const updateTrack = useSubtitleTrackStore((state) => state.updateTrack);
  const updateCue = useSubtitleTrackStore((state) => state.updateCue);
  const suggestions = useAgentStore((state) => state.suggestions);

  if (!track) {
    return <p>{status === "loading" ? "正在生成字幕轨" : "字幕稿就绪后自动生成成片字幕轨"}</p>;
  }

  return (
    <section className="subtitle-editor" aria-label="成片字幕">
      <div className="subtitle-track-settings">
        <div>
          <strong>成片字幕</strong>
          <span>白字黑描边 · 底部居中</span>
        </div>
        <label className="switch-control">
          <input
            checked={track.enabled}
            onChange={(event) => void updateTrack({ enabled: event.currentTarget.checked })}
            type="checkbox"
          />
          <span>{track.enabled ? "开启" : "关闭"}</span>
        </label>
      </div>
      <ol className="subtitle-cue-list">
        {track.cues.map((cue, index) => (
          <CueEditor
            cue={cue}
            index={index}
            key={cue.id}
            onRestore={() => void updateCue({ cueId: cue.id, restoreOriginal: true, hidden: false })}
            onSave={(text) => updateCue({ cueId: cue.id, text })}
            onToggle={() => void updateCue({ cueId: cue.id, hidden: !cue.hidden })}
            suggestionCount={suggestions.filter(
              (suggestion) => suggestion.startMs < cue.endMs && suggestion.endMs > cue.startMs
            ).length}
          />
        ))}
      </ol>
      {errorMessage ? <p className="project-error">{errorMessage}</p> : null}
    </section>
  );
}

function CueEditor({
  cue,
  index,
  onRestore,
  onSave,
  onToggle,
  suggestionCount
}: {
  cue: SubtitleCueSummary;
  index: number;
  onRestore: () => void;
  onSave: (text: string) => Promise<boolean>;
  onToggle: () => void;
  suggestionCount: number;
}) {
  const [draft, setDraft] = useState(cue.text);
  useEffect(() => setDraft(cue.text), [cue.text]);
  const maxLength = /[\u3400-\u9FFF]/u.test(draft) ? 80 : 160;
  const lowConfidence = cue.confidence !== null && cue.confidence < 0.6;
  return (
    <li className={[
      cue.hidden ? "is-hidden" : "",
      lowConfidence ? "is-low-confidence" : "",
      suggestionCount > 0 ? "has-suggestions" : ""
    ].filter(Boolean).join(" ") || undefined}>
      <div className="subtitle-cue-meta">
        <time>{`${formatTime(cue.startMs / 1_000)}–${formatTime(cue.endMs / 1_000)}`}</time>
        {suggestionCount > 0 ? <span>{suggestionCount} 条剪辑建议</span> : null}
        {lowConfidence ? <span className="low-confidence-flag">低置信，请复核</span> : null}
        <div className="subtitle-cue-actions">
          <button
            aria-label={cue.hidden ? "显示这句字幕" : "隐藏这句字幕"}
            className="icon-button"
            onClick={onToggle}
            title={cue.hidden ? "显示这句字幕" : "隐藏这句字幕"}
            type="button"
          >
            {cue.hidden ? <Eye aria-hidden="true" size={15} /> : <EyeOff aria-hidden="true" size={15} />}
          </button>
          <button
            aria-label="恢复转写原文"
            className="icon-button"
            disabled={cue.text === cue.originalText && !cue.hidden}
            onClick={onRestore}
            title="恢复转写原文"
            type="button"
          >
            <RotateCcw aria-hidden="true" size={15} />
          </button>
        </div>
      </div>
      <textarea
        aria-label={`字幕 ${index + 1}`}
        disabled={cue.hidden}
        maxLength={maxLength}
        onBlur={async () => {
          const text = draft.trim();
          if (!text || text === cue.text) return;
          if (!(await onSave(text))) setDraft(cue.text);
        }}
        onChange={(event) => setDraft(event.currentTarget.value)}
        rows={2}
        value={draft}
      />
    </li>
  );
}
