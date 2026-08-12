import { FileCode2, FileText, FolderTree, Trash2 } from "lucide-react";
import type { SkillDetail as SkillDetailType, SkillPermission } from "../../shared/skills/types";

const PERMISSION_LABELS: Record<SkillPermission, string> = {
  read_project_files: "读取项目副本",
  write_project_files: "写入本次 Skill 输出目录",
  network: "联网",
  external_api: "外部 API",
  shell: "Shell"
};

export function SkillDetail({
  skill,
  confirming,
  onConfirmingChange,
  onEnabledChange,
  onUninstall
}: {
  skill: SkillDetailType;
  confirming: boolean;
  onConfirmingChange: (value: boolean) => void;
  onEnabledChange: (enabled: boolean) => void;
  onUninstall: () => void;
}) {
  return (
    <section className="skill-detail" aria-label={`${skill.name} 详情`}>
      <div className="skill-detail-heading">
        <div>
          <h2>{skill.name}</h2>
          <p>{skill.description}</p>
        </div>
        <label className="switch-control">
          <input checked={skill.enabled} onChange={(event) => onEnabledChange(event.currentTarget.checked)} type="checkbox" />
          <span>{skill.enabled ? "启用" : "停用"}</span>
        </label>
      </div>
      <div className="skill-meta-line">
        <span>{skill.sourceType === "archive" ? "ZIP" : "文件夹"}</span>
        {skill.version ? <span>v{skill.version}</span> : null}
        {skill.hasScripts ? <span className="has-scripts"><FileCode2 aria-hidden="true" size={12} /> scripts</span> : null}
      </div>
      <section className="skill-detail-section">
        <h3><FolderTree aria-hidden="true" size={14} /> 文件</h3>
        <ul className="skill-file-tree">
          {skill.fileTree.map((file) => <li key={file}>{file}</li>)}
        </ul>
      </section>
      <section className="skill-detail-section">
        <h3><FileCode2 aria-hidden="true" size={14} /> 权限</h3>
        {skill.permissions.length > 0 ? (
          <div className="skill-permissions">
            {skill.permissions.map((permission) => <span key={permission}>{PERMISSION_LABELS[permission]}</span>)}
          </div>
        ) : <p>文档型 Skill，无执行权限。</p>}
        {skill.blockedActions.map((action) => (
          <p className="blocked-action" key={`${action.code}:${action.file}`}>禁止：{action.label} · {action.file}</p>
        ))}
      </section>
      <details className="skill-markdown-preview">
        <summary><FileText aria-hidden="true" size={14} /> SKILL.md</summary>
        <pre>{skill.content}</pre>
      </details>
      <div className="skill-danger-zone">
        {confirming ? (
          <>
            <span>历史调用记录会保留。</span>
            <button className="secondary-button" onClick={() => onConfirmingChange(false)} type="button">取消</button>
            <button className="danger-button" onClick={onUninstall} type="button">确认卸载</button>
          </>
        ) : (
          <button className="danger-link" onClick={() => onConfirmingChange(true)} type="button">
            <Trash2 aria-hidden="true" size={14} /> 卸载 Skill
          </button>
        )}
      </div>
    </section>
  );
}
