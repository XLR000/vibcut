import { useEffect, useState } from "react";
import {
  Bot,
  Download,
  FileText,
  FolderOpen,
  ListChecks,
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
import { AspectRatioSelector } from "../aspect/AspectRatioSelector";
import { useCropSettingsStore } from "../aspect/cropSettingsStore";
import { ProjectStartScreen } from "../projects/ProjectStartScreen";
import { useProjectStore } from "../projects/projectStore";
import { ProviderSetupPanel } from "../providers/ProviderSetupPanel";
import { ProviderStatusCard } from "../providers/ProviderStatusCard";
import { useProviderStore } from "../providers/providerStore";
import { LightTimeline } from "../timeline/LightTimeline";
import { TranscriptPanel } from "../transcript/TranscriptPanel";
import { SuggestionList } from "../suggestions/SuggestionList";
import { useSubtitleTrackStore } from "../subtitles/subtitleTrackStore";
import { SkillPanel } from "../skills/SkillPanel";
import { useSkillStore } from "../skills/skillStore";
import {
  subscribeToTranscriptionTasks,
  useTranscriptStore
} from "../transcript/transcriptStore";
import { WorkflowStatusBar, type WorkflowDestination } from "./WorkflowStatusBar";
import { ExportPanel } from "../export/ExportPanel";
import { subscribeToExportJobs, useExportStore } from "../export/exportStore";

const navItems = [
  { id: "agent", label: "Agent", icon: Bot },
  { id: "media", label: "素材", icon: FolderOpen },
  { id: "skills", label: "Skills", icon: Sparkles },
  { id: "export", label: "导出", icon: Download },
  { id: "settings", label: "设置", icon: Settings }
] as const;

type SidePanel = (typeof navItems)[number]["id"];

const panelCopy: Record<SidePanel, { eyebrow: string; title: string }> = {
  agent: { eyebrow: "VibCut Agent", title: "口播成片" },
  media: { eyebrow: "项目素材", title: "素材" },
  skills: { eyebrow: "能力管理", title: "Skills" },
  export: { eyebrow: "本地渲染", title: "导出" },
  settings: { eyebrow: "运行环境", title: "设置" }
};

type ReviewTab = Exclude<WorkflowDestination, "timeline">;

const reviewTabs: Array<{ id: ReviewTab; label: string; icon: typeof ListChecks }> = [
  { id: "suggestions", label: "建议", icon: ListChecks },
  { id: "transcript", label: "字幕", icon: FileText },
  { id: "media", label: "素材", icon: FolderOpen }
];

export function WorkbenchShell() {
  const [sidePanel, setSidePanel] = useState<SidePanel>("agent");
  const [sidePanelCollapsed, setSidePanelCollapsed] = useState(false);
  const [reviewTab, setReviewTab] = useState<ReviewTab>("media");
  const currentProject = useProjectStore((state) => state.currentProject);
  const currentProjectId = currentProject?.id;
  const clearAssets = useMediaStore((state) => state.clearAssets);
  const loadProjectAssets = useMediaStore((state) => state.loadProjectAssets);
  const clearTasks = useMediaTaskStore((state) => state.clear);
  const loadTasks = useMediaTaskStore((state) => state.load);
  const clearTranscript = useTranscriptStore((state) => state.clear);
  const clearAgent = useAgentStore((state) => state.clear);
  const videoId = useMediaStore((state) =>
    state.assets.find((asset) => asset.fileType === "video")?.id
  );
  const transcriptId = useTranscriptStore((state) => state.transcript?.id);
  const clearCropSettings = useCropSettingsStore((state) => state.clear);
  const loadCropSettings = useCropSettingsStore((state) => state.load);
  const clearSubtitleTrack = useSubtitleTrackStore((state) => state.clear);
  const loadSubtitleTrack = useSubtitleTrackStore((state) => state.load);
  const loadSkills = useSkillStore((state) => state.load);
  const refreshProviders = useProviderStore((state) => state.refreshProviders);
  const clearExports = useExportStore((state) => state.clear);

  useEffect(() => subscribeToMediaTasks(), []);
  useEffect(() => subscribeToTranscriptionTasks(), []);
  useEffect(() => subscribeToAgentState(), []);
  useEffect(() => subscribeToExportJobs(), []);
  useEffect(() => { void loadSkills(); }, [loadSkills]);
  useEffect(() => { void refreshProviders(); }, [refreshProviders]);

  useEffect(() => {
    if (!currentProjectId) {
      clearAssets();
      clearTasks();
      clearTranscript();
      clearAgent();
      clearCropSettings();
      clearSubtitleTrack();
      clearExports();
      return;
    }

    void loadProjectAssets(currentProjectId);
    void loadTasks(currentProjectId);
  }, [
    clearAgent,
    clearAssets,
    clearCropSettings,
    clearSubtitleTrack,
    clearTasks,
    clearTranscript,
    clearExports,
    currentProjectId,
    loadProjectAssets,
    loadTasks
  ]);

  useEffect(() => {
    if (currentProjectId && videoId) void loadCropSettings(currentProjectId, videoId);
    else clearCropSettings();
  }, [clearCropSettings, currentProjectId, loadCropSettings, videoId]);

  useEffect(() => {
    if (currentProjectId && videoId && transcriptId) {
      void loadSubtitleTrack(currentProjectId, videoId);
    } else {
      clearSubtitleTrack();
    }
  }, [clearSubtitleTrack, currentProjectId, loadSubtitleTrack, transcriptId, videoId]);

  const handleWorkflowNavigate = (destination: WorkflowDestination) => {
    if (destination === "timeline") {
      document.querySelector<HTMLElement>('[aria-label="轻量时间线"]')?.focus();
      return;
    }
    setReviewTab(destination);
  };

  return (
    <main className={sidePanelCollapsed ? "app-shell is-side-panel-collapsed" : "app-shell"} aria-label="VibCut 工作台">
      <aside className="rail" aria-label="主导航">
        <div className="brand-mark" aria-label="VibCut">
          VC
        </div>
        <nav className="rail-nav" aria-label="主导航">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.id === sidePanel;
            return (
              <button
                className={active ? "rail-button is-active" : "rail-button"}
                key={item.label}
                onClick={() => {
                  setSidePanel(item.id);
                  setSidePanelCollapsed(false);
                }}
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

      {!sidePanelCollapsed ? <section className="side-panel" aria-label="功能面板">
        <header className="panel-header">
          <div>
            <p className="eyebrow">{panelCopy[sidePanel].eyebrow}</p>
            <h1>{panelCopy[sidePanel].title}</h1>
          </div>
          <button className="icon-button" onClick={() => setSidePanelCollapsed(true)} title="折叠面板" type="button">
            <PanelLeftClose aria-hidden="true" size={18} />
            <span className="sr-only">折叠面板</span>
          </button>
        </header>

        {sidePanel === "agent" && !currentProject ? <ProjectStartScreen /> : null}
        {sidePanel === "agent" ? <AgentPanel /> : null}
        {sidePanel === "media" ? <section aria-label="素材面板"><ImportDropzone /></section> : null}
        {sidePanel === "skills" ? <SkillPanel /> : null}
        {sidePanel === "export" ? <ExportPanel /> : null}
        {sidePanel === "settings" ? <section aria-label="设置面板"><ProviderSetupPanel /></section> : null}
      </section> : null}

      <section className="workspace" aria-label="剪辑工作区">
        <header className="top-status">
          <div>
            <p className="eyebrow">当前项目</p>
            <h2>{currentProject?.name ?? "未命名项目"}</h2>
          </div>
          <ProviderStatusCard onConfigure={() => {
            setSidePanel("settings");
            setSidePanelCollapsed(false);
          }} />
        </header>

        <WorkflowStatusBar onNavigate={handleWorkflowNavigate} />

        <VideoPreviewStage />
        <LightTimeline />
      </section>

      <aside className="review-panel" aria-label="复核面板">
        <header className="review-panel-header">
          <div>
            <p className="eyebrow">Review</p>
            <h2>内容复核</h2>
          </div>
          <div className="review-tabs" role="tablist" aria-label="复核内容">
            {reviewTabs.map((tab) => {
              const Icon = tab.icon;
              const selected = reviewTab === tab.id;
              return (
                <button
                  aria-selected={selected}
                  className={selected ? "is-active" : undefined}
                  key={tab.id}
                  onClick={() => setReviewTab(tab.id)}
                  role="tab"
                  type="button"
                >
                  <Icon aria-hidden="true" size={15} />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </header>

        <div className="review-panel-body">
          {reviewTab === "suggestions" ? <SuggestionList /> : null}
          {reviewTab === "transcript" ? <TranscriptPanel /> : null}
          {reviewTab === "media" ? (
            <div className="media-panel-stack">
              <ImportDropzone />
              <AspectRatioSelector />
            </div>
          ) : null}
        </div>
      </aside>
    </main>
  );
}
