import { useEffect } from "react";
import { FileText } from "lucide-react";
import { useMediaStore } from "../import/mediaStore";
import { findSafeSubtitleForVideo } from "../import/subtitleMatching";
import { useProjectStore } from "../projects/projectStore";
import { SubtitleEditor } from "../subtitles/SubtitleEditor";
import { useSubtitleTrackStore } from "../subtitles/subtitleTrackStore";
import { useTranscriptStore } from "./transcriptStore";

export function TranscriptPanel() {
  const project = useProjectStore((state) => state.currentProject);
  const assets = useMediaStore((state) => state.assets);
  const {
    cancelTranscription,
    createFromSubtitle,
    errorMessage,
    mediaAssetId,
    status,
    tasks,
    transcript,
    startTranscription,
  } = useTranscriptStore();
  const video =
    assets.find((asset) => asset.id === mediaAssetId && asset.fileType === "video") ??
    assets.find((asset) => asset.fileType === "video");
  const videos = assets.filter((asset) => asset.fileType === "video");
  const subtitles = assets.filter((asset) => asset.fileType === "subtitle");
  const subtitle = video
    ? findSafeSubtitleForVideo(video, videos, subtitles)
    : undefined;
  const task = tasks
    .filter((item) => item.mediaAssetId === video?.id)
    .sort((left, right) => right.updatedAt - left.updatedAt)[0];
  const subtitleTrack = useSubtitleTrackStore((state) => state.track);
  const loadSubtitleTrack = useSubtitleTrackStore((state) => state.load);

  useEffect(() => {
    if (
      project && video && transcript &&
      (subtitleTrack?.transcriptId !== transcript.id || subtitleTrack.mediaAssetId !== video.id)
    ) {
      void loadSubtitleTrack(project.id, video.id);
    }
  }, [loadSubtitleTrack, project, subtitleTrack, transcript, video]);

  return (
    <section className="transcript-panel" aria-label="字幕稿">
      <header>
        <div>
          <p className="eyebrow">字幕稿</p>
          <h2>{transcript ? `${transcript.segments.length} 个片段` : "等待转写或字幕"}</h2>
        </div>
        <FileText aria-hidden="true" size={18} />
      </header>
      {!transcript ? (
        <>
          <p>可从已导入的 SRT / VTT 生成字幕稿，或使用本机 Whisper 自动转写。</p>
          <button
            className="secondary-button"
            disabled={!project || !subtitle || !video || status === "creating"}
            onClick={() =>
              project &&
              subtitle &&
              video &&
              void createFromSubtitle(project.id, subtitle.id, video.id)
            }
            type="button"
          >
            {status === "creating" ? "解析中" : "从字幕文件生成"}
          </button>
          {video ? (
            <button
              className="secondary-button"
              disabled={!project || status === "creating"}
              onClick={() => project && void startTranscription(project.id, video.id)}
              type="button"
            >
              {status === "creating"
                ? "转写中"
                : task?.status === "failed" || task?.status === "cancelled"
                  ? "重试本地转写"
                  : "本地转写"}
            </button>
          ) : null}
          {task && (task.status === "running" || task.status === "queued") ? (
            <div className="transcription-progress">
              <span>{task.message}</span>
              <progress max={100} value={task.progress} />
              <button
                className="secondary-button"
                onClick={() => void cancelTranscription(task.id)}
                type="button"
              >
                取消
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <SubtitleEditor />
          {subtitle && video ? (
            <button
              className="secondary-button"
              disabled={!project || status === "creating"}
              onClick={() =>
                project &&
                void createFromSubtitle(project.id, subtitle.id, video.id)
              }
              type="button"
            >
              {status === "creating" ? "替换中" : "用字幕文件替换"}
            </button>
          ) : null}
        </>
      )}
      <p className="cloud-disclosure">
        本地转写不发送音频，首次使用会下载约 260 MB 模型；启用云转写时，将在任务前提示并仅发送音频。
      </p>
      {errorMessage ? <p className="project-error">{errorMessage}</p> : null}
    </section>
  );
}
