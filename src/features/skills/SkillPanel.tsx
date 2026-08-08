import { useMemo, useState } from "react";
import { FileArchive, FolderPlus, Search, Sparkles } from "lucide-react";
import { SkillDetail } from "./SkillDetail";
import { useSkillStore } from "./skillStore";

export function SkillPanel() {
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { errorMessage, importSource, select, selected, setEnabled, skills, status, uninstall } = useSkillStore();
  const visible = useMemo(() => {
    const value = query.trim().toLowerCase();
    return value ? skills.filter((skill) => `${skill.name} ${skill.description}`.toLowerCase().includes(value)) : skills;
  }, [query, skills]);

  return (
    <section className="skill-panel" aria-label="Skills 管理">
      <div className="skill-import-actions">
        <button className="secondary-button" disabled={status === "importing"} onClick={() => void importSource("directory")} type="button">
          <FolderPlus aria-hidden="true" size={15} /> 文件夹
        </button>
        <button className="secondary-button" disabled={status === "importing"} onClick={() => void importSource("archive")} type="button">
          <FileArchive aria-hidden="true" size={15} /> ZIP
        </button>
      </div>
      <label className="skill-search">
        <Search aria-hidden="true" size={14} />
        <input aria-label="搜索 Skill" onChange={(event) => setQuery(event.currentTarget.value)} placeholder="搜索" value={query} />
      </label>
      {status === "importing" ? <p className="skill-state">正在校验并安装 Skill</p> : null}
      {errorMessage ? <p className="project-error">{errorMessage}</p> : null}
      {skills.length === 0 && status !== "loading" && status !== "importing" ? (
        <div className="skill-empty"><Sparkles aria-hidden="true" size={22} /><p>还没有安装 Skill</p></div>
      ) : (
        <ul className="skill-list">
          {visible.map((skill) => (
            <li key={skill.id}>
              <button
                className={selected?.id === skill.id ? "is-selected" : undefined}
                onClick={() => { setConfirming(false); void select(skill.id); }}
                type="button"
              >
                <span className="skill-list-heading">
                  <strong>{skill.name}</strong>
                  <em>{skill.sourceType === "archive" ? "ZIP" : "文件夹"}</em>
                </span>
                <small>{skill.enabled ? skill.description : `已停用 · ${skill.description}`}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected ? (
        <SkillDetail
          confirming={confirming}
          onConfirmingChange={setConfirming}
          onEnabledChange={(enabled) => void setEnabled(selected.id, enabled)}
          onUninstall={() => { setConfirming(false); void uninstall(selected.id); }}
          skill={selected}
        />
      ) : null}
    </section>
  );
}
