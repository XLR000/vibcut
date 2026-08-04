import { useEffect, useMemo, useRef, useState } from "react";
import { Film, Maximize2, Pause, Play, RotateCcw, X } from "lucide-react";
import { useMediaStore } from "../import/mediaStore";
import { useMediaTaskStore } from "../media-tasks/mediaTaskStore";
import { useProjectStore } from "../projects/projectStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { useTimelineStore } from "../timeline/timelineStore";
import { formatTime } from "../../shared/time/formatTime";
import { nextPlayableSourceMs, sourceToOutputMs } from "../../shared/timeline/mapping";

export function VideoPreviewStage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [fitMode, setFitMode] = useState<"contain" | "cover">("contain");
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const project = useProjectStore((state) => state.currentProject);
  const assets = useMediaStore((state) => state.assets);
  const tasks = useMediaTaskStore((state) => state.tasks);
  const taskProjectId = useMediaTaskStore((state) => state.projectId);
  const taskStoreStatus = useMediaTaskStore((state) => state.status);
  const startTask = useMediaTaskStore((state) => state.start);
  const cancelTask = useMediaTaskStore((state) => state.cancel);
  const taskError = useMediaTaskStore((state) => state.errorMessage);
  const timeline = useTimelineEditorStore((state) => state.timeline);
  const {
    clearPlaybackRange,
    currentTime,
    duration,
    isPlaying,
    playbackEndTime,
    playbackRequestId,
    playbackStartTime,
    setCurrentTime,
    setDuration,
    setIsPlaying,
    seekTo,
    togglePlaybackRequestId
  } = useTimelineStore();
  const videoAsset = assets.find((asset) => asset.fileType === "video") ?? null;
  const task = useMemo(
    () =>
      tasks
        .filter((item) => item.assetId === videoAsset?.id)
        .sort((left, right) => right.updatedAt - left.updatedAt)[0] ?? null,
    [tasks, videoAsset?.id]
  );
  const sourceUrl = task?.previewUrl ?? (videoAsset ? `vibcut-media://asset/${videoAsset.id}` : "");

  useEffect(() => {
    if (
      project &&
      videoAsset &&
      !task &&
      taskProjectId === project.id &&
      taskStoreStatus === "ready"
    ) {
      void startTask(project.id, videoAsset.id);
    }
  }, [project, startTask, task, taskProjectId, taskStoreStatus, videoAsset]);

  useEffect(() => {
    if (!videoAsset) {
      setCurrentTime(0);
      setDuration(0);
      clearPlaybackRange();
    }
  }, [clearPlaybackRange, setCurrentTime, setDuration, videoAsset]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && Math.abs(video.currentTime - currentTime) > 0.15) {
      video.currentTime = currentTime;
    }
  }, [currentTime, sourceUrl]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || playbackRequestId === 0 || playbackStartTime === null) return;
    video.currentTime = playbackStartTime;
    void playVideo(video);
  }, [playbackRequestId, playbackStartTime]);

  useEffect(() => {
    if (!timeline) return;
    const sourceMs = currentTime * 1_000;
    const nextMs = nextPlayableSourceMs(timeline.clips, sourceMs);
    if (nextMs !== null && Math.abs(nextMs - sourceMs) > 15) {
      seekTo(nextMs / 1_000);
    } else if (nextMs === null && timeline.clips.length === 0) {
      videoRef.current?.pause();
      seekTo(0);
    }
  }, [timeline?.currentVersionId]);

  useEffect(() => {
    if (togglePlaybackRequestId > 0) void togglePlayback();
  }, [togglePlaybackRequestId]);

  async function playVideo(video: HTMLVideoElement): Promise<void> {
    setPlaybackError(null);
    try {
      await video.play();
    } catch {
      clearPlaybackRange();
      setIsPlaying(false);
      setPlaybackError("片段播放失败，请重试预览");
    }
  }

  async function togglePlayback() {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (video.paused) {
      clearPlaybackRange();
      if (timeline) {
        const sourceMs = currentTime * 1_000;
        const nextMs = nextPlayableSourceMs(timeline.clips, sourceMs)
          ?? timeline.clips[0]?.sourceStartMs;
        if (nextMs === undefined) return;
        video.currentTime = nextMs / 1_000;
        setCurrentTime(video.currentTime);
      }
      await playVideo(video);
    } else {
      video.pause();
    }
  }

  function handleTimeUpdate(video: HTMLVideoElement) {
    if (
      playbackStartTime !== null &&
      video.currentTime < playbackStartTime - 0.15
    ) {
      video.currentTime = playbackStartTime;
      return;
    }
    if (playbackEndTime !== null && video.currentTime >= playbackEndTime) {
      video.pause();
      video.currentTime = playbackEndTime;
      setCurrentTime(playbackEndTime);
      clearPlaybackRange();
      return;
    }
    if (timeline) {
      const sourceMs = video.currentTime * 1_000;
      const nextMs = nextPlayableSourceMs(timeline.clips, sourceMs);
      if (nextMs !== null && Math.abs(nextMs - sourceMs) > 15) {
        video.currentTime = nextMs / 1_000;
        setCurrentTime(video.currentTime);
        return;
      }
      if (nextMs === null) {
        const lastClip = timeline.clips.at(-1);
        video.pause();
        video.currentTime = (lastClip?.sourceEndMs ?? 0) / 1_000;
        setCurrentTime(video.currentTime);
        return;
      }
    }
    setCurrentTime(video.currentTime);
  }

  const displayedCurrentTime = timeline
    ? sourceToOutputMs(timeline.clips, currentTime * 1_000) / 1_000
    : currentTime;
  const displayedDuration = timeline ? timeline.outputDurationMs / 1_000 : duration;

  return (
    <section className="preview-stage" aria-label="视频预览">
      <div className="safe-frame">
        {videoAsset ? (
          <video
            className={`preview-video fit-${fitMode}`}
            key={sourceUrl}
            onDurationChange={(event) => setDuration(event.currentTarget.duration)}
            onEnded={() => {
              setIsPlaying(false);
              clearPlaybackRange();
            }}
            onPause={() => setIsPlaying(false)}
            onPlay={() => setIsPlaying(true)}
            onError={() => setPlaybackError("片段播放失败，请重试预览")}
            onTimeUpdate={(event) => handleTimeUpdate(event.currentTarget)}
            ref={videoRef}
            src={sourceUrl}
          />
        ) : (
          <>
            <Film aria-hidden="true" size={36} />
            <p>导入视频后在这里预览</p>
          </>
        )}
        {task && (task.status === "queued" || task.status === "running") ? (
          <div className="media-task-overlay" aria-label="媒体任务进度">
            <span>{task.message}</span>
            <progress max={100} value={task.progress} />
            <button
              aria-label="取消媒体任务"
              className="icon-button"
              onClick={() => void cancelTask(task.id)}
              title="取消媒体任务"
              type="button"
            >
              <X aria-hidden="true" size={16} />
            </button>
          </div>
        ) : null}
        {task?.status === "failed" || task?.status === "cancelled" || taskError ? (
          <div className="preview-error">
            <span>
              {task?.status === "cancelled"
                ? "预览准备已取消"
                : (task?.errorMessage ?? taskError)}
            </span>
            {project && videoAsset ? (
              <button
                className="secondary-button"
                onClick={() => void startTask(project.id, videoAsset.id, true)}
                type="button"
              >
                重试
              </button>
            ) : null}
          </div>
        ) : null}
        {playbackError ? (
          <div className="preview-error">
            <span>{playbackError}</span>
            {project && videoAsset ? (
              <button
                className="secondary-button"
                onClick={() => {
                  setPlaybackError(null);
                  void startTask(project.id, videoAsset.id, true);
                }}
                type="button"
              >
                重试预览
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="preview-controls">
        <button
          className="icon-button"
          disabled={!videoAsset}
          onClick={() => void togglePlayback()}
          title={isPlaying ? "暂停" : "播放"}
          type="button"
        >
          {isPlaying ? <Pause aria-hidden="true" size={18} /> : <Play aria-hidden="true" size={18} />}
          <span className="sr-only">{isPlaying ? "暂停" : "播放"}</span>
        </button>
        <time>{`${formatTime(displayedCurrentTime)} / ${formatTime(displayedDuration)}`}</time>
        <button
          className="icon-button"
          disabled={!videoAsset}
          onClick={() => setFitMode((mode) => (mode === "contain" ? "cover" : "contain"))}
          title={fitMode === "contain" ? "填满预览" : "适配预览"}
          type="button"
        >
          {fitMode === "contain" ? (
            <Maximize2 aria-hidden="true" size={18} />
          ) : (
            <RotateCcw aria-hidden="true" size={18} />
          )}
          <span className="sr-only">{fitMode === "contain" ? "填满预览" : "适配预览"}</span>
        </button>
      </div>
    </section>
  );
}
