import { useEffect } from "react";
import {
  Bot,
  Download,
  FolderOpen,
  PanelLeftClose,
  Settings,
  Sparkles
} from "lucide-react";
import { ImportDropzone } from "../import/ImportDropzone";
import { AgentPanel } from "../agent/AgentPanel";
import { subscribeToAgentState, useAgentStore } from "../agent/agentStore";
import { useMediaStore } from "../import/mediaStore";
import {
  subscribeToMediaTasks,
  useMediaTaskStore
} from "../media-tasks/mediaTaskStore";
import { VideoPreviewStage } from "../preview/VideoPreviewStage";
import { AspectRatioSelector } from "../projects/AspectRatioSelector";
import { ProjectStartScreen } from "../projects/ProjectStartScreen";
import { useProjectStore } from "../projects/projectStore";
import { ProviderSetupPanel } from "../providers/ProviderSetupPanel";
import { ProviderStatusCard } from "../providers/ProviderStatusCard";
import { LightTimeline } from "../timeline/LightTimeline";
import { TranscriptPanel } from "../transcript/TranscriptPanel";
import { SuggestionList } from "../suggestions/SuggestionList";
import {
  subscribeToTranscriptionTasks,
  useTranscriptStore
} from "../transcript/transcriptStore";

const navItems = [
  { label: "Agent", icon: Bot, active: true, title: "Agent（当前面板）" },
  { label: "素材", icon: FolderOpen, active: false, title: "素材（暂未开放）" },
  { label: "Skills", icon: Sparkles, active: false, title: "Skills（暂未开放）" },
  { label: "导出", icon: Download, active: false, title: "导出（暂未开放）" },
  { label: "设置", icon: Settings, active: false, title: "设置（暂未开放）" }
];

export function WorkbenchShell() {
  const currentProject = useProjectStore((state) => state.currentProject);
  const currentProjectId = currentProject?.id;
  const clearAssets = useMediaStore((state) => state.clearAssets);
  const loadProjectAssets = useMediaStore((state) => state.loadProjectAssets);
  const clearTasks = useMediaTaskStore((state) => state.clear);
  const loadTasks = useMediaTaskStore((state) => state.load);
  const clearTranscript = useTranscriptStore((state) => state.clear);
  const clearAgent = useAgentStore((state) => state.clear);

  useEffect(() => subscribeToMediaTasks(), []);
  useEffect(() => subscribeToTranscriptionTasks(), []);
  useEffect(() => subscribeToAgentState(), []);

  useEffect(() => {
    if (!currentProjectId) {
      clearAssets();
      clearTasks();
      clearTranscript();
      clearAgent();
      return;
    }

    void loadProjectAssets(currentProjectId);
    void loadTasks(currentProjectId);
  }, [clearAgent, clearAssets, clearTasks, clearTranscript, currentProjectId, loadProjectAssets, loadTasks]);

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
                disabled
                key={item.label}
                title={item.title}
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
          <button className="icon-button" disabled title="折叠面板（暂未开放）" type="button">
            <PanelLeftClose aria-hidden="true" size={18} />
            <span className="sr-only">折叠面板</span>
          </button>
        </header>

        <ProjectStartScreen />

        <ImportDropzone />
        <TranscriptPanel />

        <AspectRatioSelector />

        <ProviderSetupPanel />

        <AgentPanel />
      </section>

      <section className="workspace" aria-label="剪辑工作区">
        <header className="top-status">
          <div>
            <p className="eyebrow">当前项目</p>
            <h2>{currentProject?.name ?? "未命名项目"}</h2>
          </div>
          <ProviderStatusCard />
        </header>

        <VideoPreviewStage />
        <SuggestionList />
        <LightTimeline />
      </section>
    </main>
  );
}
