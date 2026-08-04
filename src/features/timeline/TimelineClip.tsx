import type { CSSProperties, MouseEvent } from "react";
import { formatTime } from "../../shared/time/formatTime";

export function TimelineClip({
  durationMs,
  endMs,
  label,
  onSelect,
  selected = false,
  startMs,
  subtitle = false
}: {
  durationMs: number;
  endMs: number;
  label: string;
  onSelect?: () => void;
  selected?: boolean;
  startMs: number;
  subtitle?: boolean;
}) {
  const style = {
    "--clip-left": `${durationMs > 0 ? (startMs / durationMs) * 100 : 0}%`,
    "--clip-width": `${durationMs > 0 ? ((endMs - startMs) / durationMs) * 100 : 0}%`
  } as CSSProperties;
  return (
    <button
      aria-pressed={selected}
      className={`timeline-clip${subtitle ? " is-subtitle" : ""}${selected ? " is-selected" : ""}`}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        onSelect?.();
      }}
      style={style}
      title={`${label} ${formatTime(startMs / 1_000)}–${formatTime(endMs / 1_000)}`}
      type="button"
    >
      {!subtitle ? <span className="clip-handle is-start" aria-hidden="true" /> : null}
      <span>{label}</span>
      {!subtitle ? <span className="clip-handle is-end" aria-hidden="true" /> : null}
    </button>
  );
}
