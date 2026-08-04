import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { formatTime } from "../../shared/time/formatTime";
import type { TranscriptSegmentSummary } from "../../shared/transcripts/types";
import { useAgentStore } from "../agent/agentStore";
import { useMediaStore } from "../import/mediaStore";
import { findSafeSubtitleForVideo } from "../import/subtitleMatching";
import { useProjectStore } from "../projects/projectStore";
import { useTranscriptStore } from "./transcriptStore";

export function TranscriptPanel() {
  const project = useProjectStore((state) => state.currentProject);
  const assets = useMediaStore((state) => state.assets);
  const suggestions = useAgentStore((state) => state.suggestions);
  const {
    cancelTranscription,
    createFromSubtitle,
    errorMessage,
    mediaAssetId,
    status,
    tasks,
    transcript,
    startTranscription,
    updateSegment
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
          <ol className="transcript-segments">
            {transcript.segments.map((segment) => (
              <SegmentEditor
                key={segment.id}
                projectId={project?.id}
                segment={segment}
                suggestionCount={suggestions.filter(
                  (suggestion) =>
                    suggestion.mediaAssetId === transcript.mediaAssetId &&
                    suggestion.startMs < segment.endMs &&
                    suggestion.endMs > segment.startMs
                ).length}
                updateSegment={updateSegment}
              />
            ))}
          </ol>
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

function SegmentEditor({
  projectId,
  segment,
  suggestionCount,
  updateSegment
}: {
  projectId?: string;
  segment: TranscriptSegmentSummary;
  suggestionCount: number;
  updateSegment: (projectId: string, segmentId: string, text: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(segment.text);
  useEffect(() => setDraft(segment.text), [segment.text]);
  const maxLength = /[\u3400-\u9FFF]/u.test(draft) ? 80 : 160;
  const isLowConfidence = segment.confidence !== null && segment.confidence < 0.6;
  const className = [
    isLowConfidence ? "is-low-confidence" : "",
    suggestionCount > 0 ? "has-suggestions" : ""
  ].filter(Boolean).join(" ") || undefined;

  return (
    <li className={className}>
      <div className="transcript-segment-meta">
        <time>{`${formatTime(segment.startMs / 1_000)}–${formatTime(segment.endMs / 1_000)}`}</time>
        <div className="transcript-segment-flags">
          {suggestionCount > 0 ? <span className="suggestion-flag">{suggestionCount} 条剪辑建议</span> : null}
          {isLowConfidence ? <span>低置信，请复核</span> : null}
        </div>
      </div>
      <textarea
        aria-label={`字幕 ${segment.position + 1}`}
        onBlur={async () => {
          const text = draft.trim();
          if (!projectId || text === segment.text) return;
          if (!(await updateSegment(projectId, segment.id, text))) {
            setDraft(segment.text);
          }
        }}
        onChange={(event) => setDraft(event.currentTarget.value)}
        maxLength={maxLength}
        rows={2}
        value={draft}
      />
    </li>
  );
}
