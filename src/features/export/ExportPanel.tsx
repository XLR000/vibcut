import { Download, FolderOpen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PLATFORM_EXPORT_PRESETS, type PlatformExportPresetId } from "../../shared/export/presets";
import type { ExportResolution } from "../../shared/export/types";
import { useCropSettingsStore } from "../aspect/cropSettingsStore";
import { useMediaStore } from "../import/mediaStore";
import { useMediaTaskStore } from "../media-tasks/mediaTaskStore";
import { useProjectStore } from "../projects/projectStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { useSubtitleTrackStore } from "../subtitles/subtitleTrackStore";
import { ExportProgress } from "./ExportProgress";
import { useExportStore } from "./exportStore";

const resolutions: Array<{ id: ExportResolution; label: string }> = [
  { id: "1080p", label: "1080p" },
  { id: "4k", label: "4K" },
  { id: "source", label: "原始" },
  { id: "custom", label: "自定义" }
];

export function ExportPanel() {
  const project = useProjectStore((state) => state.currentProject);
  const video = useMediaStore((state) => state.assets.find((asset) => asset.fileType === "video"));
  const previewReady = useMediaTaskStore((state) => state.tasks.some((task) =>
    task.assetId === video?.id && task.status === "succeeded" && Boolean(task.previewUrl)
  ));
  const timeline = useTimelineEditorStore((state) => state.timeline);
  const cropRatio = useCropSettingsStore((state) => state.settings?.aspectRatio ?? "16:9");
  const subtitleEnabled = useSubtitleTrackStore((state) => state.track?.enabled ?? false);
  const store = useExportStore();
  const [platformId, setPlatformId] = useState<PlatformExportPresetId>(presetForRatio(cropRatio));
  const [resolution, setResolution] = useState<ExportResolution>("1080p");
  const [customWidth, setCustomWidth] = useState("1280");
  const [customHeight, setCustomHeight] = useState("720");
  const [includeSubtitles, setIncludeSubtitles] = useState(subtitleEnabled);
  const [outputPath, setOutputPath] = useState("");
  const [targetExists, setTargetExists] = useState(false);
  const aspectRatio = useMemo(() => PLATFORM_EXPORT_PRESETS.find((preset) => preset.id === platformId)!.aspectRatio, [platformId]);
  const latestJob = store.jobs[0] ?? null;
  const active = latestJob?.status === "queued" || latestJob?.status === "running";
  const ready = Boolean(project && video && timeline?.clips.length && previewReady && outputPath && !active);

  useEffect(() => {
    if (project && video) void store.load(project.id, video.id);
    else store.clear();
  }, [project?.id, video?.id]);

  useEffect(() => {
    setIncludeSubtitles(subtitleEnabled);
  }, [project?.id, subtitleEnabled, video?.id]);

  const selectPath = async () => {
    const result = await window.vibcut?.exports?.selectPath({
      defaultName: `${video?.fileName.replace(/\.[^.]+$/, "") || "VibCut"}-成片.mp4`
    });
    if (result?.filePath) {
      setOutputPath(result.filePath);
      setTargetExists(result.exists);
    }
  };

  const start = async () => {
    if (!project || !video || !ready) return;
    const overwriteExisting = targetExists
      ? window.confirm("目标文件已存在，确认覆盖？源素材不会被修改。")
      : false;
    if (targetExists && !overwriteExisting) return;
    await store.start({
      projectId: project.id,
      mediaAssetId: video.id,
      resolution,
      aspectRatio,
      ...(resolution === "custom" ? {
        customWidth: Number(customWidth),
        customHeight: Number(customHeight)
      } : {}),
      includeSubtitles,
      outputPath,
      overwriteExisting
    });
  };

  return (
    <section className="export-panel" aria-label="视频导出">
      <div className="export-field">
        <label htmlFor="export-platform">发布平台</label>
        <select id="export-platform" onChange={(event) => setPlatformId(event.target.value as PlatformExportPresetId)} value={platformId}>
          {PLATFORM_EXPORT_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label} · {preset.aspectRatio}</option>)}
        </select>
      </div>

      <fieldset className="export-field">
        <legend>分辨率</legend>
        <div className="export-segments">
          {resolutions.map((item) => <button aria-pressed={resolution === item.id} className={resolution === item.id ? "is-active" : undefined} key={item.id} onClick={() => setResolution(item.id)} type="button">{item.label}</button>)}
        </div>
      </fieldset>

      {resolution === "custom" ? (
        <div className="export-dimensions">
          <label>宽度<input aria-label="导出宽度" inputMode="numeric" onChange={(event) => setCustomWidth(event.target.value)} value={customWidth} /></label>
          <span>×</span>
          <label>高度<input aria-label="导出高度" inputMode="numeric" onChange={(event) => setCustomHeight(event.target.value)} value={customHeight} /></label>
        </div>
      ) : null}

      <dl className="export-codecs" aria-label="文件格式与编码">
        <div><dt>格式</dt><dd>MP4</dd></div>
        <div><dt>视频</dt><dd>H.264</dd></div>
        <div><dt>音频</dt><dd>AAC</dd></div>
      </dl>

      <label className="export-check"><input checked={includeSubtitles} onChange={(event) => setIncludeSubtitles(event.target.checked)} type="checkbox" />烧录字幕</label>

      <div className="export-field">
        <label htmlFor="export-path">文件位置</label>
        <div className="export-path-row">
          <input id="export-path" readOnly value={outputPath} />
          <button className="icon-button" onClick={() => void selectPath()} title="选择导出位置" type="button"><FolderOpen aria-hidden="true" size={17} /><span className="sr-only">选择导出位置</span></button>
        </div>
      </div>

      {!previewReady ? <p className="export-readiness">预览尚未就绪</p> : null}
      {!timeline?.clips.length ? <p className="export-readiness">时间线尚未生成</p> : null}
      {store.errorMessage ? <p className="project-error">{store.errorMessage}</p> : null}
      <button className="primary-button export-submit" disabled={!ready} onClick={() => void start()} type="button"><Download aria-hidden="true" size={16} />导出 MP4</button>

      {latestJob ? <ExportProgress
        job={latestJob}
        onCancel={() => void store.cancel(latestJob.id)}
        onOpenLocation={() => void store.openLocation(latestJob.id)}
        onRetry={() => {
          if (window.confirm("使用原设置重试？如目标文件已存在将被覆盖。")) void store.retry(latestJob.id, true);
        }}
      /> : null}
    </section>
  );
}

function presetForRatio(ratio: "16:9" | "9:16" | "1:1"): PlatformExportPresetId {
  return ratio === "9:16" ? "vertical" : ratio === "1:1" ? "xiaohongshu" : "youtube";
}
