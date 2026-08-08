import { AlertCircle, Ban, Check, Circle, LoaderCircle, RotateCcw, Square } from "lucide-react";
import type { AgentRunStepSummary, AgentRunSummary } from "../../shared/agent/types";

const EMPTY_STEPS: AgentRunStepSummary[] = [
  emptyStep("transcript", "转写就绪", 0),
  emptyStep("skill", "选择 Skill", 1),
  emptyStep("analysis", "分析字幕", 2),
  emptyStep("suggestions", "生成剪辑建议", 3)
];

export function AgentExecutionTree({
  run,
  onCancel,
  onRetry
}: {
  run: AgentRunSummary | null;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const steps = run?.steps ?? EMPTY_STEPS;
  const isRunning = run?.status === "queued" || run?.status === "running" || run?.status === "awaiting_permission";
  const canRetry = run?.status === "failed" || run?.status === "cancelled";

  return (
    <section className="execution-tree" aria-label="执行流">
      <div className="agent-section-heading">
        <h2>执行流</h2>
        {isRunning ? (
          <button className="icon-button" onClick={onCancel} title="取消分析" type="button">
            <Square aria-hidden="true" size={14} />
            <span className="sr-only">取消分析</span>
          </button>
        ) : canRetry ? (
          <button className="icon-button" onClick={onRetry} title="重试分析" type="button">
            <RotateCcw aria-hidden="true" size={15} />
            <span className="sr-only">重试分析</span>
          </button>
        ) : null}
      </div>
      <ol>
        {steps.map((step) => (
          <li className={step.key === "skill" ? "is-skill-step" : undefined} key={step.id}>
            <StepIcon status={step.status} />
            <div>
              <strong>{step.label}</strong>
              <span>{step.message}</span>
              {step.key === "skill" && run ? (
                <details className="skill-step-details">
                  <summary>查看 Skill 调用详情</summary>
                  <p><b>Skill</b>{run.skillName}</p>
                  <p><b>输入</b>{run.instruction}</p>
                  <p><b>结果</b>{step.message}</p>
                </details>
              ) : null}
            </div>
            <time>{formatDuration(step)}</time>
          </li>
        ))}
      </ol>
      {run?.errorMessage ? <p className="agent-error">{run.errorMessage}</p> : null}
    </section>
  );
}

function StepIcon({ status }: { status: AgentRunStepSummary["status"] }) {
  if (status === "succeeded") return <Check aria-hidden="true" className="step-icon succeeded" size={15} />;
  if (status === "running") return <LoaderCircle aria-hidden="true" className="step-icon running" size={15} />;
  if (status === "failed") return <AlertCircle aria-hidden="true" className="step-icon failed" size={15} />;
  if (status === "cancelled") return <Ban aria-hidden="true" className="step-icon cancelled" size={15} />;
  return <Circle aria-hidden="true" className="step-icon queued" size={15} />;
}

function formatDuration(step: AgentRunStepSummary): string {
  if (step.startedAt === null || step.endedAt === null) return "";
  const duration = Math.max(0, step.endedAt - step.startedAt);
  return duration < 1_000 ? `${duration}ms` : `${(duration / 1_000).toFixed(1)}s`;
}

function emptyStep(
  key: AgentRunStepSummary["key"],
  label: string,
  position: number
): AgentRunStepSummary {
  return {
    id: `empty-${key}`,
    runId: "",
    key,
    label,
    status: "queued",
    message: "等待执行",
    position,
    startedAt: null,
    endedAt: null
  };
}
