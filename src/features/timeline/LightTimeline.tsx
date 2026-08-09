import { useEffect, useState } from "react";
import { Captions, Film, Magnet, MoreHorizontal } from "lucide-react";
import { sourceToOutputMs, outputToSourceMs, snapOutputMs } from "../../shared/timeline/mapping";
import { useMediaStore } from "../import/mediaStore";
import { useProjectStore } from "../projects/projectStore";
import { useSubtitleTrackStore } from "../subtitles/subtitleTrackStore";
import { CutPointMarker } from "./CutPointMarker";
import { TimelineClip } from "./TimelineClip";
import { TimelineClipInspector } from "./TimelineClipInspector";
import { TimelineTrack } from "./TimelineTrack";
import { TimelineRuler } from "./TimelineRuler";
import { UndoRedoControls } from "./UndoRedoControls";
import { useTimelineEditorStore } from "./timelineEditorStore";
import { useTimelineStore } from "./timelineStore";

export function LightTimeline() {
  const project = useProjectStore((state) => state.currentProject);
  const video = useMediaStore((state) => state.assets.find((asset) => asset.fileType === "video"));
  const { currentTime, duration, seekTo, setZoom, zoom } = useTimelineStore();
  const requestTogglePlayback = useTimelineStore((state) => state.requestTogglePlayback);
  const [scrollLeft, setScrollLeft] = useState(0);
  const editor = useTimelineEditorStore();
  const subtitleTrackUpdatedAt = useSubtitleTrackStore((state) => state.track?.updatedAt);
  const timeline = editor.timeline;
  const outputDurationMs = timeline?.outputDurationMs ?? duration * 1_000;
  const currentOutputMs = timeline
    ? sourceToOutputMs(timeline.clips, currentTime * 1_000)
    : currentTime * 1_000;
  const selectedClip = timeline?.clips.find((clip) => clip.id === editor.selectedClipId) ?? null;
  const isBusy = editor.status === "saving" || editor.status === "applying";

  useEffect(() => {
    if (project && video) void editor.load(project.id, video.id);
    else editor.clear();
  }, [project?.id, subtitleTrackUpdatedAt, video?.id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof Element && target.matches("input, textarea, select")) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) void editor.redo();
        else void editor.undo();
      } else if ((event.key === "Delete" || event.key === "Backspace") && editor.selectedClipId) {
        event.preventDefault();
        void editor.deleteClip(editor.selectedClipId);
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoom(zoom + 0.5);
      } else if (event.key === "-") {
        event.preventDefault();
        setZoom(zoom - 0.5);
      } else if (event.key === " ") {
        event.preventDefault();
        requestTogglePlayback();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editor, requestTogglePlayback, setZoom, zoom]);

  const seekOutput = (valueMs: number) => {
    const bounded = Math.min(Math.max(valueMs, 0), outputDurationMs);
    const outputMs = timeline && editor.snappingEnabled
      ? snapOutputMs(bounded, timeline.clips, timeline.subtitles, 150 / zoom)
      : bounded;
    seekTo((timeline ? outputToSourceMs(timeline.clips, outputMs) : outputMs) / 1_000);
  };

  return (
    <section className="timeline" aria-label="轻量时间线" tabIndex={-1}>
      <header className="timeline-header">
        <div>
          <p className="eyebrow">轻量时间线</p>
          <h2>{timeline ? `${timeline.clips.length} 个结果片段` : "结果轨 / 字幕轨"}</h2>
        </div>
        <div className="timeline-tools">
          <input aria-label="时间轴缩放" max="4" min="1" onChange={(event) => setZoom(Number(event.target.value))} step="0.5" type="range" value={zoom} />
          <button aria-pressed={editor.snappingEnabled} className="icon-button" onClick={editor.toggleSnapping} title="吸附" type="button">
            <Magnet aria-hidden="true" size={17} /><span className="sr-only">吸附</span>
          </button>
          <UndoRedoControls canRedo={timeline?.canRedo ?? false} canUndo={timeline?.canUndo ?? false} disabled={isBusy} onRedo={() => void editor.redo()} onUndo={() => void editor.undo()} />
          <button className="icon-button" onClick={editor.showScopeMessage} title="更多剪辑操作" type="button">
            <MoreHorizontal aria-hidden="true" size={18} /><span className="sr-only">更多剪辑操作</span>
          </button>
        </div>
      </header>
      {editor.scopeMessage ? <p className="timeline-scope-message" role="status">{editor.scopeMessage}</p> : null}
      {selectedClip ? (
        <TimelineClipInspector
          clip={selectedClip}
          disabled={isBusy}
          onAdjust={(edge, deltaMs) => void editor.adjustBoundary(selectedClip.id, edge, deltaMs)}
          onDelete={() => void editor.deleteClip(selectedClip.id)}
        />
      ) : null}
      <TimelineRuler durationMs={outputDurationMs} onScroll={setScrollLeft} scrollLeft={scrollLeft} zoom={zoom} />
      <TimelineTrack currentMs={currentOutputMs} durationMs={outputDurationMs} icon={<Film aria-hidden="true" size={16} />} label="视频结果" onScroll={setScrollLeft} onSeek={seekOutput} scrollLeft={scrollLeft} zoom={zoom}>
        {timeline ? timeline.clips.map((clip) => (
          <TimelineClip durationMs={outputDurationMs} endMs={clip.outputEndMs} key={clip.id} label={`片段 ${clip.position + 1}`} onSelect={() => editor.selectClip(clip.id)} selected={clip.id === editor.selectedClipId} startMs={clip.outputStartMs} />
        )) : <span className="empty-clip">{video ? "应用剪辑建议后生成结果轨" : "等待视频素材"}</span>}
        {timeline?.clips.slice(1).map((clip) => <CutPointMarker durationMs={outputDurationMs} key={`cut-${clip.id}`} onSeek={seekOutput} outputMs={clip.outputStartMs} />)}
      </TimelineTrack>
      <TimelineTrack currentMs={currentOutputMs} durationMs={outputDurationMs} icon={<Captions aria-hidden="true" size={16} />} label="字幕" onScroll={setScrollLeft} onSeek={seekOutput} scrollLeft={scrollLeft} subtitle zoom={zoom}>
        {timeline?.subtitles.length ? timeline.subtitles.map((subtitle) => (
          <TimelineClip durationMs={outputDurationMs} endMs={subtitle.outputEndMs} key={subtitle.id} label={subtitle.text} startMs={subtitle.outputStartMs} subtitle />
        )) : <span className="empty-clip">{timeline ? "当前结果没有字幕" : "等待时间线"}</span>}
      </TimelineTrack>
      {editor.errorMessage ? <p className="timeline-error">{editor.errorMessage}</p> : null}
    </section>
  );
}
