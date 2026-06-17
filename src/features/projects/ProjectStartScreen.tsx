import { useEffect } from "react";
import { FolderOpen, Plus, Trash2, X } from "lucide-react";
import { useProjectStore } from "./projectStore";

export function ProjectStartScreen() {
  const {
    createProject,
    deleteProject,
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
              <div className="recent-project-actions">
                <button
                  className="remove-recent-button"
                  onClick={() => void removeRecentProject(project.id)}
                  title="从最近项目移除"
                  type="button"
                >
                  <X aria-hidden="true" size={14} />
                  <span className="sr-only">从最近项目移除</span>
                </button>
                <button
                  className="delete-project-button"
                  onClick={() => {
                    const confirmed = window.confirm(
                      `确认删除「${project.name}」的 VibCut 项目文件？原始素材不会被删除。`
                    );

                    if (confirmed) {
                      void deleteProject(project.id, true);
                    }
                  }}
                  title="删除项目文件"
                  type="button"
                >
                  <Trash2 aria-hidden="true" size={14} />
                  <span className="sr-only">删除项目文件</span>
                </button>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
