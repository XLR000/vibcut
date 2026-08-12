import { AlertTriangle, Ban, Check, X } from "lucide-react";
import type { SkillInvocationSummary, SkillPermission } from "../../shared/skills/types";

const LABELS: Record<SkillPermission, string> = {
  read_project_files: "读取当前项目副本",
  write_project_files: "写入本次 Skill 独立输出目录",
  network: "访问网络",
  external_api: "调用外部 API",
  shell: "执行 Shell 命令"
};

const ACCESS_LABELS = { read: "读取", write: "写入", execute: "执行" } as const;

export function PermissionPrompt({
  request,
  onDecision
}: {
  request: SkillInvocationSummary;
  onDecision: (allow: boolean) => void;
}) {
  return (
    <section className="permission-prompt" aria-label="Skill 权限确认">
      <div className="permission-heading">
        <AlertTriangle aria-hidden="true" size={17} />
        <div><strong>{request.skillName}</strong><span>本次任务请求 scripts 权限</span></div>
      </div>
      <ul>
        {request.permissions.map((permission) => <li key={permission}>{LABELS[permission]}</li>)}
      </ul>
      {request.fileAccesses.length > 0 ? (
        <div className="permission-files">
          <strong>本次涉及文件</strong>
          <ul>
            {request.fileAccesses.map((access) => (
              <li key={`${access.mode}:${access.path}`}>
                <span>{ACCESS_LABELS[access.mode]}</span>
                <code>{access.path}</code>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p>授权仅对本次调用有效；删除原素材和覆盖源文件始终禁止。</p>
      <div className="permission-actions">
        <button className="secondary-button" onClick={() => onDecision(false)} type="button"><X aria-hidden="true" size={14} />拒绝</button>
        <button className="primary-button" onClick={() => onDecision(true)} type="button"><Check aria-hidden="true" size={14} />允许本次</button>
      </div>
      {request.blockedActions.length > 0 ? (
        <p className="blocked-action"><Ban aria-hidden="true" size={13} />检测到禁止动作，无法授权。</p>
      ) : null}
    </section>
  );
}
