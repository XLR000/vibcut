import { useEffect, useMemo, useState } from "react";
import { Clapperboard, Send, X } from "lucide-react";
import { formatTime } from "../../shared/time/formatTime";
import { useMediaStore } from "../import/mediaStore";
import { useProjectStore } from "../projects/projectStore";
import { useProviderStore } from "../providers/providerStore";
import { useTranscriptStore } from "../transcript/transcriptStore";
import { useTimelineEditorStore } from "../timeline/timelineEditorStore";
import { AgentExecutionTree } from "./AgentExecutionTree";
import { useAgentStore } from "./agentStore";
import { PermissionPrompt } from "../permissions/PermissionPrompt";
import { useSkillStore } from "../skills/skillStore";

const DEFAULT_INSTRUCTION = "整理成节奏紧凑、能直接发布的口播视频";

export function AgentPanel() {
  const [instruction, setInstruction] = useState(DEFAULT_INSTRUCTION);
  const [skillId, setSkillId] = useState("");
  const project = useProjectStore((state) => state.currentProject);
  const assets = useMediaStore((state) => state.assets);
  const transcript = useTranscriptStore((state) => state.transcript);
  const transcriptMediaId = useTranscriptStore((state) => state.mediaAssetId);
  const providers = useProviderStore((state) => state.providers);
  const { clear, load, run, start, cancel, decidePermission, permissionRequest, status } = useAgentStore();
  const installedSkills = useSkillStore((state) => state.skills);
  const skills = useMemo(() => installedSkills.filter((skill) => skill.enabled), [installedSkills]);
  const video = assets.find(
    (asset) => asset.fileType === "video" && asset.id === transcriptMediaId
  ) ?? assets.find((asset) => asset.fileType === "video");
  const activeProvider = project?.settings.cloudAiEnabled
    ? providers.find((provider) => provider.isDefault && provider.authStatus === "connected")
    : undefined;
  const timeline = useTimelineEditorStore((state) => state.timeline);
  const selectedClipId = useTimelineEditorStore((state) => state.selectedClipId);
  const selectClip = useTimelineEditorStore((state) => state.selectClip);
  const selectedClip = timeline?.clips.find((clip) => clip.id === selectedClipId) ?? null;

  useEffect(() => {
    if (!project || !video) {
      clear();
      return;
    }
    void load(project.id, video.id);
  }, [clear, load, project, video]);

  function runAnalysis() {
    if (!project || !video) return;
    const scopedInstruction = selectedClip
      ? `${instruction}\n只处理时间线片段 ${selectedClip.position + 1}（${formatTime(selectedClip.sourceStartMs / 1_000)}–${formatTime(selectedClip.sourceEndMs / 1_000)}）。`
      : instruction;
    void start(project.id, video.id, scopedInstruction, skillId || undefined);
  }

  return (
    <section className="agent-panel" aria-label="Agent 指令">
      <div className="agent-section-heading">
        <div>
          <p className="eyebrow">剪辑目标</p>
          <h2>口播粗剪</h2>
        </div>
        {run?.status === "succeeded" ? <span className="agent-summary">已生成建议</span> : null}
      </div>
      {selectedClip ? (
        <div className="agent-context" aria-label="当前 Agent 上下文">
          <Clapperboard aria-hidden="true" size={14} />
          <span>
            片段 {selectedClip.position + 1} · {formatTime(selectedClip.sourceStartMs / 1_000)}–{formatTime(selectedClip.sourceEndMs / 1_000)}
          </span>
          <button onClick={() => selectClip(null)} title="移除上下文" type="button">
            <X aria-hidden="true" size={13} />
            <span className="sr-only">移除上下文</span>
          </button>
        </div>
      ) : null}
      <textarea
        aria-label="剪辑目标"
        disabled={!project || !video}
        maxLength={1000}
        onChange={(event) => setInstruction(event.currentTarget.value)}
        rows={3}
        value={instruction}
      />
      <label className="agent-skill-select">
        <span>Skill</span>
        <select aria-label="选择 Skill" onChange={(event) => setSkillId(event.currentTarget.value)} value={skillId}>
          <option value="">自动选择</option>
          {skills.map((skill) => <option key={skill.id} value={skill.id}>{skill.name}</option>)}
        </select>
      </label>
      <div className="agent-command-row">
        <p>
          {activeProvider
            ? `将向 ${activeProvider.displayName} 发送字幕文本，不发送视频。`
            : "使用本地口播规则，不发送视频或字幕。"}
        </p>
        <button
          className="primary-button"
          disabled={!project || !video || !transcript || status === "running" || status === "awaiting_permission" || !instruction.trim()}
          onClick={runAnalysis}
          type="button"
        >
          <Send aria-hidden="true" size={15} />
          {status === "awaiting_permission" ? "等待授权" : status === "running" ? "分析中" : "生成建议"}
        </button>
      </div>
      {project && permissionRequest ? (
        <PermissionPrompt
          onDecision={(allow) => void decidePermission(project.id, permissionRequest.id, allow)}
          request={permissionRequest}
        />
      ) : null}
      {!transcript && video ? <p className="agent-hint">字幕完成后会自动开始分析。</p> : null}
      <AgentExecutionTree
        onCancel={() => run && void cancel(run.id)}
        onRetry={runAnalysis}
        run={run}
      />
    </section>
  );
}
