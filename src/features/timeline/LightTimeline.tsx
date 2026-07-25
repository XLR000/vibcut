import { Captions, Film, Undo2 } from "lucide-react";
import { formatTime } from "../../shared/time/formatTime";
import { useMediaStore } from "../import/mediaStore";
import { useTimelineStore } from "./timelineStore";

export function LightTimeline() {
  const videoAsset = useMediaStore((state) => state.assets.find((asset) => asset.fileType === "video"));
  const { currentTime, duration, setCurrentTime } = useTimelineStore();
  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <section className="timeline" aria-label="轻量时间线">
      <header className="timeline-header">
        <div>
          <p className="eyebrow">轻量时间线</p>
          <h2>结果轨 / 字幕轨</h2>
        </div>
        <div className="timeline-tools">
          <label>
            <span className="sr-only">时间轴缩放</span>
            <input
              aria-label="时间轴缩放"
              disabled
              max="4"
              min="1"
              step="0.5"
              title="时间轴缩放（Phase 7 开放）"
              type="range"
              value="1"
            />
          </label>
          <button className="icon-button" disabled title="撤销（Phase 7 开放）" type="button">
            <Undo2 aria-hidden="true" size={18} />
            <span className="sr-only">撤销</span>
          </button>
        </div>
      </header>

      <div className="time-ruler" aria-hidden="true">
        {[0, 0.2, 0.4, 0.6, 0.8, 1].map((ratio) => (
          <span key={ratio}>{formatTime(duration * ratio)}</span>
        ))}
      </div>

      <TrackRow
        currentProgress={progress}
        duration={duration}
        icon={<Film aria-hidden="true" size={16} />}
        label="视频结果"
        onSeek={setCurrentTime}
      >
        <span className={videoAsset ? "result-clip" : "empty-clip"}>
          {videoAsset?.fileName ?? "等待视频素材"}
        </span>
      </TrackRow>

      <TrackRow
        currentProgress={progress}
        duration={duration}
        icon={<Captions aria-hidden="true" size={16} />}
        label="字幕"
        onSeek={setCurrentTime}
        subtitle
      >
        <span className="empty-clip">等待字幕稿</span>
      </TrackRow>
    </section>
  );
}

function TrackRow({
  children,
  currentProgress,
  duration,
  icon,
  label,
  onSeek,
  subtitle = false
}: {
  children: React.ReactNode;
  currentProgress: number;
  duration: number;
  icon: React.ReactNode;
  label: string;
  onSeek: (time: number) => void;
  subtitle?: boolean;
}) {
  return (
    <div className="track-row">
      <div className="track-label">
        {icon}
        {label}
      </div>
      <button
        aria-label={`${label}时间轴`}
        className={subtitle ? "track-lane subtitle-lane" : "track-lane"}
        disabled={duration <= 0}
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          onSeek(((event.clientX - bounds.left) / bounds.width) * duration);
        }}
        type="button"
      >
        <span className="playhead" style={{ left: `${currentProgress}%` }} />
        {children}
      </button>
    </div>
  );
}
