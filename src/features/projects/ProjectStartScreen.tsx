import { useEffect } from "react";
import { FolderOpen, Plus, X } from "lucide-react";
import { useProjectStore } from "./projectStore";

export function ProjectStartScreen() {
  const {
    createProject,
    errorMessage,
    loadRecentProjects,
    openProject,
    recentProjects,
    removeRecentProject,
    status
  } = useProjectStore();

  useEffect(() => {
    void loadRecentProjects();
  }, [loadRecentProjects]);

  return (
    <section className="project-start" aria-label="项目启动">
      <button
        className="create-project-button"
        disabled={status === "loading"}
        onClick={() => void createProject()}
        type="button"
      >
        <Plus aria-hidden="true" size={18} />
        新建本地项目
      </button>

      <div className="recent-projects" aria-label="最近项目">
        <header>
          <h2>最近项目</h2>
          {status === "loading" ? <span>加载中</span> : null}
        </header>

        {errorMessage ? <p className="project-error">{errorMessage}</p> : null}

        {recentProjects.length === 0 && status !== "loading" ? (
          <p className="empty-recent">还没有项目。新建一个，别盯着空列表装深沉。</p>
        ) : null}

        <ol>
          {recentProjects.map((project) => (
            <li key={project.id}>
              <button
                className="recent-project-button"
                onClick={() => void openProject(project.id)}
                type="button"
              >
                <FolderOpen aria-hidden="true" size={16} />
                <span>{project.name}</span>
              </button>
              <button
                className="remove-recent-button"
                onClick={() => void removeRecentProject(project.id)}
                title="从最近项目移除"
                type="button"
              >
                <X aria-hidden="true" size={14} />
                <span className="sr-only">从最近项目移除</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
