import { Minus, Plus, Trash2 } from "lucide-react";
import type { TimelineClipSummary } from "../../shared/timeline/types";
import { formatTime } from "../../shared/time/formatTime";

export function TimelineClipInspector({
  clip,
  disabled,
  onAdjust,
  onDelete
}: {
  clip: TimelineClipSummary;
  disabled: boolean;
  onAdjust: (edge: "start" | "end", deltaMs: number) => void;
  onDelete: () => void;
}) {
  return (
    <div className="timeline-inspector" aria-label="片段边界">
      <span>片段 {clip.position + 1}</span>
      <BoundaryStepper
        disabled={disabled}
        label="入点"
        onDecrease={() => onAdjust("start", -100)}
        onIncrease={() => onAdjust("start", 100)}
        valueMs={clip.sourceStartMs}
      />
      <BoundaryStepper
        disabled={disabled}
        label="出点"
        onDecrease={() => onAdjust("end", -100)}
        onIncrease={() => onAdjust("end", 100)}
        valueMs={clip.sourceEndMs}
      />
      <button className="icon-button" disabled={disabled} onClick={onDelete} title="删除结果片段" type="button">
        <Trash2 aria-hidden="true" size={15} />
        <span className="sr-only">删除结果片段</span>
      </button>
    </div>
  );
}

function BoundaryStepper({
  disabled,
  label,
  onDecrease,
  onIncrease,
  valueMs
}: {
  disabled: boolean;
  label: string;
  onDecrease: () => void;
  onIncrease: () => void;
  valueMs: number;
}) {
  return (
    <div className="boundary-stepper">
      <span>{label}</span>
      <button disabled={disabled} onClick={onDecrease} title={`${label}减少 0.1 秒`} type="button">
        <Minus aria-hidden="true" size={13} />
      </button>
      <time>{formatTime(valueMs / 1_000)}</time>
      <button disabled={disabled} onClick={onIncrease} title={`${label}增加 0.1 秒`} type="button">
        <Plus aria-hidden="true" size={13} />
      </button>
    </div>
  );
}
