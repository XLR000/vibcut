import type { ExportJobSummary } from "../../shared/export/types";
import { CheckCircle2, FolderOpen, LoaderCircle, RotateCcw, X } from "lucide-react";

export function ExportProgress({
  job,
  onCancel,
  onOpenLocation,
  onRetry
}: {
  job: ExportJobSummary;
  onCancel: () => void;
  onOpenLocation: () => void;
  onRetry: () => void;
}) {
  const active = job.status === "queued" || job.status === "running";
  return (
    <section className={`export-progress is-${job.status}`} aria-label="导出状态">
      <div className="export-progress-heading">
        {active ? <LoaderCircle className="is-spinning" aria-hidden="true" size={17} /> : null}
        {job.status === "succeeded" ? <CheckCircle2 aria-hidden="true" size={17} /> : null}
        <strong>{job.message}</strong>
        <span>{job.progress}%</span>
      </div>
      <progress aria-label="导出进度" max="100" value={job.progress} />
      {active ? (
        <p>{job.estimatedRemainingMs !== null ? `预计剩余 ${formatDuration(job.estimatedRemainingMs)}` : `${formatDuration(job.elapsedMs)} 已用`}</p>
      ) : null}
      {job.errorMessage ? <p className="project-error">{job.errorMessage}</p> : null}
      <div className="export-progress-actions">
        {active ? <button className="secondary-button" onClick={onCancel} type="button"><X aria-hidden="true" size={14} />取消</button> : null}
        {job.status === "failed" || job.status === "cancelled" ? <button className="secondary-button" onClick={onRetry} type="button"><RotateCcw aria-hidden="true" size={14} />重试</button> : null}
        {job.status === "succeeded" ? <button className="secondary-button" onClick={onOpenLocation} type="button"><FolderOpen aria-hidden="true" size={14} />在访达中显示</button> : null}
      </div>
    </section>
  );
}

function formatDuration(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1_000));
  return seconds >= 60 ? `${Math.floor(seconds / 60)}分${seconds % 60}秒` : `${seconds}秒`;
}
