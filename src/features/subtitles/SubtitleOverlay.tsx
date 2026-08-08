import { useSubtitleTrackStore } from "./subtitleTrackStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { useTimelineStore } from "../timeline/timelineStore";

export function SubtitleOverlay() {
  const track = useSubtitleTrackStore((state) => state.track);
  const timeline = useTimelineEditorStore((state) => state.timeline);
  const currentTimeMs = useTimelineStore((state) => state.currentTime * 1_000);
  if (!track?.enabled) return null;
  if (timeline) {
    const projected = timeline.subtitles.find(
      (subtitle) => subtitle.sourceStartMs <= currentTimeMs && subtitle.sourceEndMs > currentTimeMs
    );
    const currentCue = track.cues.find(
      (item) => item.transcriptSegmentId === projected?.transcriptSegmentId && !item.hidden
    );
    return currentCue ? <div className="subtitle-overlay">{currentCue.text}</div> : null;
  }
  const cue = track.cues.find(
    (item) => !item.hidden && item.startMs <= currentTimeMs && item.endMs > currentTimeMs
  );
  return cue ? <div className="subtitle-overlay">{cue.text}</div> : null;
}
