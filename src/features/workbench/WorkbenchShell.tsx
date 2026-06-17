import {
  Bot,
  Captions,
  Download,
  Film,
  FolderOpen,
  Maximize2,
  PanelLeftClose,
  Play,
  Settings,
  Sparkles,
  Undo2,
  Upload,
  Wand2
} from "lucide-react";
import { ProjectStartScreen } from "../projects/ProjectStartScreen";
import { useProjectStore } from "../projects/projectStore";

const navItems = [
  { label: "Agent", icon: Bot, active: true },
  { label: "素材", icon: FolderOpen, active: false },
  { label: "Skills", icon: Sparkles, active: false },
  { label: "导出", icon: Download, active: false },
  { label: "设置", icon: Settings, active: false }
];

const executionSteps = [
  { label: "等待素材", state: "idle" },
  { label: "转写与分析", state: "queued" },
  { label: "生成剪辑建议", state: "queued" },
  { label: "应用到时间线", state: "queued" }
];

export function WorkbenchShell() {
  const currentProject = useProjectStore((state) => state.currentProject);

  return (
    <main className="app-shell" aria-label="VibCut 工作台">
      <aside className="rail" aria-label="主导航">
        <div className="brand-mark" aria-label="VibCut">
          VC
        </div>
        <nav className="rail-nav" aria-label="主导航">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                className={item.active ? "rail-button is-active" : "rail-button"}
                key={item.label}
                title={item.label}
                type="button"
              >
                <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
                <span className="sr-only">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <section className="side-panel" aria-label="Agent 面板">
        <header className="panel-header">
          <div>
            <p className="eyebrow">VibCut Agent</p>
            <h1>口播成片</h1>
          </div>
          <button className="icon-button" title="折叠面板" type="button">
            <PanelLeftClose aria-hidden="true" size={18} />
            <span className="sr-only">折叠面板</span>
          </button>
        </header>

        <ProjectStartScreen />

        <section className="import-card" aria-label="素材导入">
          <div className="import-icon">
            <Upload aria-hidden="true" size={22} />
          </div>
          <div>
            <h2>导入口播素材</h2>
            <p>MP4 / MOV，单项目最多 30 分钟</p>
          </div>
        </section>

        <section className="agent-input" aria-label="Agent 指令">
          <label htmlFor="agent-command">剪辑目标</label>
          <textarea
            id="agent-command"
            placeholder="节奏紧一点，去掉停顿和重复表达"
            rows={4}
          />
          <button className="primary-button" type="button">
            <Wand2 aria-hidden="true" size={17} />
            开始分析
          </button>
        </section>

        <section className="execution-tree" aria-label="执行流">
          <h2>执行流</h2>
          <ol>
            {executionSteps.map((step) => (
              <li key={step.label}>
                <span className={`step-dot ${step.state}`} />
                <span>{step.label}</span>
              </li>
            ))}
          </ol>
        </section>
      </section>

      <section className="workspace" aria-label="剪辑工作区">
        <header className="top-status">
          <div>
            <p className="eyebrow">当前项目</p>
            <h2>{currentProject?.name ?? "未命名项目"}</h2>
          </div>
          <div className="status-pills" aria-label="Provider 状态">
            <span>Codex 未连接</span>
            <span>Claude Code 未连接</span>
            <span>第三方 API 未配置</span>
          </div>
        </header>

        <section className="preview-stage" aria-label="视频预览">
          <div className="safe-frame">
            <Film aria-hidden="true" size={36} />
            <p>等待预览</p>
          </div>
          <div className="preview-controls">
            <button className="icon-button" title="播放" type="button">
              <Play aria-hidden="true" size={18} />
              <span className="sr-only">播放</span>
            </button>
            <time>00:00.0</time>
            <button className="icon-button" title="适配预览" type="button">
              <Maximize2 aria-hidden="true" size={18} />
              <span className="sr-only">适配预览</span>
            </button>
          </div>
        </section>

        <section className="timeline" aria-label="轻量时间线">
          <header className="timeline-header">
            <div>
              <p className="eyebrow">轻量时间线</p>
              <h2>结果轨 / 字幕轨</h2>
            </div>
            <button className="icon-button" title="撤销" type="button">
              <Undo2 aria-hidden="true" size={18} />
              <span className="sr-only">撤销</span>
            </button>
          </header>

          <div className="time-ruler" aria-hidden="true">
            <span>00:00</span>
            <span>01:00</span>
            <span>02:00</span>
            <span>03:00</span>
            <span>04:00</span>
            <span>05:00</span>
          </div>

          <div className="track-row">
            <div className="track-label">
              <Film aria-hidden="true" size={16} />
              视频结果
            </div>
            <div className="track-lane">
              <span className="playhead" />
              <span className="empty-clip">等待剪辑结果</span>
            </div>
          </div>

          <div className="track-row">
            <div className="track-label">
              <Captions aria-hidden="true" size={16} />
              字幕
            </div>
            <div className="track-lane subtitle-lane">
              <span className="empty-clip">等待字幕稿</span>
            </div>
          </div>
        </section>
      </section>
    </main>
  );
}
