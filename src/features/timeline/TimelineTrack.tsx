import { useEffect, useRef, type ReactNode } from "react";

export function TimelineTrack({
  children,
  currentMs,
  durationMs,
  icon,
  label,
  onSeek,
  onScroll,
  scrollLeft,
  subtitle = false,
  zoom
}: {
  children: ReactNode;
  currentMs: number;
  durationMs: number;
  icon: ReactNode;
  label: string;
  onSeek: (outputMs: number) => void;
  onScroll: (scrollLeft: number) => void;
  scrollLeft: number;
  subtitle?: boolean;
  zoom: number;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scrollRef.current;
    if (element && Math.abs(element.scrollLeft - scrollLeft) > 1) {
      element.scrollLeft = scrollLeft;
    }
  }, [scrollLeft]);
  const seekFromClientX = (clientX: number, element: HTMLElement) => {
    const bounds = element.getBoundingClientRect();
    onSeek(((clientX - bounds.left) / bounds.width) * durationMs);
  };
  return (
    <div className="track-row">
      <div className="track-label">{icon}{label}</div>
      <div
        className="track-scroll"
        onScroll={(event) => onScroll(event.currentTarget.scrollLeft)}
        ref={scrollRef}
      >
        <div
          aria-label={`${label}时间轴`}
          aria-valuemax={durationMs}
          aria-valuemin={0}
          aria-valuenow={Math.round(currentMs)}
          className={`track-lane${subtitle ? " subtitle-lane" : ""}`}
          onClick={(event) => seekFromClientX(event.clientX, event.currentTarget)}
          onKeyDown={(event) => {
            const seekByKey: Record<string, number> = {
              ArrowLeft: Math.max(0, currentMs - 100),
              ArrowRight: Math.min(durationMs, currentMs + 100),
              Home: 0,
              End: durationMs
            };
            const next = seekByKey[event.key];
            if (next !== undefined) {
              event.preventDefault();
              onSeek(next);
            }
          }}
          role="slider"
          style={{ width: `${zoom * 100}%` }}
          tabIndex={durationMs > 0 ? 0 : -1}
        >
          <span
            className="playhead"
            style={{ left: `${durationMs > 0 ? (currentMs / durationMs) * 100 : 0}%` }}
          />
          {children}
        </div>
      </div>
    </div>
  );
}
