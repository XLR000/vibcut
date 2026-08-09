import {
  AlertCircle,
  CheckCircle2,
  Circle,
  FileText,
  ListChecks,
  LoaderCircle,
  Scissors,
  Video
} from "lucide-react";
import { useAgentStore } from "../agent/agentStore";
import { useMediaStore } from "../import/mediaStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { useTranscriptStore } from "../transcript/transcriptStore";

export type WorkflowDestination = "suggestions" | "transcript" | "media" | "timeline";
type StageState = "pending" | "running" | "ready" | "done" | "cancelled" | "error";

interface WorkflowStage {
  id: "media" | "transcript" | "suggestions" | "timeline";
  label: string;
  detail: string;
  state: StageState;
  destination: WorkflowDestination;
  icon: typeof Video;
}

export function WorkflowStatusBar({
  onNavigate
}: {
  onNavigate: (destination: WorkflowDestination) => void;
}) {
  const assets = useMediaStore((state) => state.assets);
  const mediaError = useMediaStore((state) => state.errorMessage);
  const transcript = useTranscriptStore((state) => state.transcript);
  const transcriptStatus = useTranscriptStore((state) => state.status);
  const transcriptError = useTranscriptStore((state) => state.errorMessage);
  const transcriptionTasks = useTranscriptStore((state) => state.tasks);
  const run = useAgentStore((state) => state.run);
  const suggestions = useAgentStore((state) => state.suggestions);
  const agentError = useAgentStore((state) => state.errorMessage);
  const timeline = useTimelineEditorStore((state) => state.timeline);
  const timelineStatus = useTimelineEditorStore((state) => state.status);
  const timelineError = useTimelineEditorStore((state) => state.errorMessage);
  const stages = buildStages({
    hasVideo: assets.some((asset) => asset.fileType === "video"),
    mediaError,
    hasTranscript: Boolean(transcript),
    transcriptRunning: transcriptStatus === "creating" || transcriptionTasks.some(
      (task) => task.status === "queued" || task.status === "running"
    ),
    transcriptError,
    runStatus: run?.status ?? null,
    suggestionCount: suggestions.length,
    agentError,
    hasTimeline: Boolean(timeline),
    timelineStatus,
    timelineError
  });
  const activeIndex = stages.findIndex((stage) => stage.state !== "done");

  return (
    <nav className="workflow-status-bar" aria-label="口播处理流程">
      {stages.map((stage, index) => {
        const StageIcon = stage.icon;
        const StatusIcon = statusIcon(stage.state);
        return (
          <button
            aria-current={index === activeIndex ? "step" : undefined}
            className={`workflow-stage is-${stage.state}`}
            key={stage.id}
            onClick={() => onNavigate(stage.destination)}
            type="button"
          >
            <StageIcon aria-hidden="true" className="stage-kind-icon" size={15} />
            <span className="stage-copy">
              <strong>{stage.label}</strong>
              <small>{stage.detail}</small>
            </span>
            <StatusIcon
              aria-hidden="true"
              className={stage.state === "running" ? "stage-status-icon is-spinning" : "stage-status-icon"}
              size={15}
            />
          </button>
        );
      })}
    </nav>
  );
}

function statusIcon(state: StageState): typeof Circle {
  if (state === "done") return CheckCircle2;
  if (state === "error") return AlertCircle;
  if (state === "running") return LoaderCircle;
  return Circle;
}

function buildStages(input: {
  hasVideo: boolean;
  mediaError: string | null;
  hasTranscript: boolean;
  transcriptRunning: boolean;
  transcriptError: string | null;
  runStatus: "queued" | "running" | "awaiting_permission" | "succeeded" | "failed" | "cancelled" | null;
  suggestionCount: number;
  agentError: string | null;
  hasTimeline: boolean;
  timelineStatus: "idle" | "loading" | "applying" | "saving" | "ready" | "error";
  timelineError: string | null;
}): WorkflowStage[] {
  const mediaState: StageState = input.hasVideo ? "done" : input.mediaError ? "error" : "pending";
  const transcriptState: StageState = input.transcriptError
    ? "error"
    : input.transcriptRunning
      ? "running"
      : input.hasTranscript
        ? "done"
        : "pending";
  const suggestionState: StageState = input.runStatus === "succeeded"
    ? input.suggestionCount > 0 ? "ready" : "done"
    : input.runStatus === "queued" || input.runStatus === "running" || input.runStatus === "awaiting_permission"
      ? "running"
      : input.runStatus === "cancelled"
        ? "cancelled"
        : input.runStatus === "failed" || input.agentError
          ? "error"
          : "pending";
  const timelineState: StageState = input.timelineStatus === "error" || input.timelineError
    ? "error"
    : input.timelineStatus === "applying" || input.timelineStatus === "saving"
      ? "running"
      : input.hasTimeline
        ? "done"
        : input.suggestionCount > 0
          ? "ready"
          : "pending";

  return [
    { id: "media", label: "素材", detail: input.hasVideo ? "已导入" : mediaState === "error" ? "需处理" : "待导入", state: mediaState, destination: "media", icon: Video },
    { id: "transcript", label: "字幕", detail: transcriptState === "done" ? "已就绪" : transcriptState === "running" ? "处理中" : transcriptState === "error" ? "需处理" : "等待素材", state: transcriptState, destination: "transcript", icon: FileText },
    { id: "suggestions", label: "建议", detail: suggestionState === "ready" ? `${input.suggestionCount} 条待复核` : suggestionState === "done" ? "分析完成" : input.runStatus === "awaiting_permission" ? "等待授权" : suggestionState === "running" ? "分析中" : suggestionState === "cancelled" ? "已取消，可重跑" : suggestionState === "error" ? "需处理" : "等待字幕", state: suggestionState, destination: "suggestions", icon: ListChecks },
    { id: "timeline", label: "时间线", detail: timelineState === "done" ? "已生成" : timelineState === "ready" ? "待应用" : timelineState === "running" ? "生成中" : timelineState === "error" ? "需处理" : "等待建议", state: timelineState, destination: "timeline", icon: Scissors }
  ];
}
