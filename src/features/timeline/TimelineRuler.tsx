import { useEffect, useRef } from "react";
import { formatTime } from "../../shared/time/formatTime";

export function TimelineRuler({
  durationMs,
  onScroll,
  scrollLeft,
  zoom
}: {
  durationMs: number;
  onScroll: (scrollLeft: number) => void;
  scrollLeft: number;
  zoom: number;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scrollRef.current;
    if (element && Math.abs(element.scrollLeft - scrollLeft) > 1) {
      element.scrollLeft = scrollLeft;
    }
  }, [scrollLeft]);
  return (
    <div className="time-ruler-row" aria-hidden="true">
      <span />
      <div
        className="time-ruler-scroll"
        onScroll={(event) => onScroll(event.currentTarget.scrollLeft)}
        ref={scrollRef}
      >
        <div className="time-ruler" style={{ width: `${zoom * 100}%` }}>
          {[0, 0.2, 0.4, 0.6, 0.8, 1].map((ratio) => (
            <span key={ratio}>{formatTime(durationMs * ratio / 1_000)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
