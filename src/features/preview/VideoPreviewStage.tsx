import { useEffect, useMemo, useRef, useState } from "react";
import { Film, Maximize2, Pause, Play, RotateCcw, X } from "lucide-react";
import { useMediaStore } from "../import/mediaStore";
import { useMediaTaskStore } from "../media-tasks/mediaTaskStore";
import { useProjectStore } from "../projects/projectStore";
import { useTimelineStore } from "../timeline/timelineStore";
import { formatTime } from "../../shared/time/formatTime";

export function VideoPreviewStage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [fitMode, setFitMode] = useState<"contain" | "cover">("contain");
  const project = useProjectStore((state) => state.currentProject);
  const assets = useMediaStore((state) => state.assets);
  const tasks = useMediaTaskStore((state) => state.tasks);
  const taskProjectId = useMediaTaskStore((state) => state.projectId);
  const taskStoreStatus = useMediaTaskStore((state) => state.status);
  const startTask = useMediaTaskStore((state) => state.start);
  const cancelTask = useMediaTaskStore((state) => state.cancel);
  const taskError = useMediaTaskStore((state) => state.errorMessage);
  const { currentTime, duration, isPlaying, setCurrentTime, setDuration, setIsPlaying } =
    useTimelineStore();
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
    }
  }, [setCurrentTime, setDuration, videoAsset]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && Math.abs(video.currentTime - currentTime) > 0.15) {
      video.currentTime = currentTime;
    }
  }, [currentTime, sourceUrl]);

  async function togglePlayback() {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (video.paused) {
      await video.play();
    } else {
      video.pause();
    }
  }

  return (
    <section className="preview-stage" aria-label="视频预览">
      <div className="safe-frame">
        {videoAsset ? (
          <video
            className={`preview-video fit-${fitMode}`}
            key={sourceUrl}
            onDurationChange={(event) => setDuration(event.currentTarget.duration)}
            onEnded={() => setIsPlaying(false)}
            onPause={() => setIsPlaying(false)}
            onPlay={() => setIsPlaying(true)}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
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
        <time>{`${formatTime(currentTime)} / ${formatTime(duration)}`}</time>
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
