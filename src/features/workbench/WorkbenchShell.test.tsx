import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkbenchShell } from "./WorkbenchShell";
import { useProjectStore } from "../projects/projectStore";
import { useMediaStore } from "../import/mediaStore";
import type { MediaAssetSummary } from "../../shared/media/types";
import { createAsset, createProject } from "./workbenchTestFixtures";
import { setupWorkbenchTest } from "./workbenchTestSetup";

beforeEach(() => {
  setupWorkbenchTest();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WorkbenchShell", () => {
  it("renders the required rail entries and lightweight timeline", async () => {
    render(<WorkbenchShell />);

    await waitFor(() => expect(window.vibcut?.projects.listRecent).toHaveBeenCalled());
    await waitFor(() => expect(window.vibcut?.providers.refreshStatuses).toHaveBeenCalled());
    expect(screen.getByRole("navigation", { name: "主导航" })).toBeInTheDocument();
    expect(screen.getByTitle("Agent")).toBeEnabled();
    expect(screen.getByTitle("素材")).toBeEnabled();
    expect(screen.getByTitle("Skills")).toBeEnabled();
    expect(screen.getByTitle("导出")).toBeEnabled();
    expect(screen.getByTitle("设置")).toBeEnabled();
    expect(screen.getByTitle("折叠面板")).toBeEnabled();
    expect(screen.getByTitle("播放")).toBeDisabled();
    expect(screen.getByTitle("重置主体位置")).toBeDisabled();
    expect(screen.getByTitle("撤销")).toBeDisabled();
    expect(screen.getByRole("region", { name: "素材导入" })).toHaveTextContent("MP4 / MOV");
    const providerStatus = screen.getByLabelText("Provider 状态");
    expect(providerStatus).toHaveTextContent("Codex");
    expect(providerStatus).toHaveTextContent("Claude Code");
    expect(providerStatus).toHaveTextContent("通义千问");
    expect(providerStatus).toHaveTextContent("自定义 Responses");
    expect(screen.queryByRole("region", { name: "设置面板" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新建本地项目" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "配置 Provider" }));
    expect(screen.getByRole("region", { name: "设置面板" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Provider 设置" })).toHaveTextContent("Codex");
    fireEvent.click(screen.getByTitle("Agent"));
    expect(screen.getByRole("region", { name: "画面比例" })).toHaveTextContent("9:16");
    expect(screen.getByRole("region", { name: "Agent 指令" })).toHaveTextContent(
      "口播粗剪"
    );
    fireEvent.click(screen.getByTitle("Skills"));
    expect(screen.getByRole("region", { name: "Skills 管理" })).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("素材"));
    expect(screen.getByRole("region", { name: "素材面板" })).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("设置"));
    expect(screen.getByRole("region", { name: "设置面板" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Provider 设置" })).toHaveTextContent("Codex");
    expect(screen.getByRole("region", { name: "轻量时间线" })).toHaveTextContent("视频结果");
    expect(screen.getByRole("region", { name: "轻量时间线" })).toHaveTextContent("字幕");
  });

  it("collapses the side panel and reopens it from the rail", async () => {
    render(<WorkbenchShell />);

    await waitFor(() => expect(window.vibcut?.projects.listRecent).toHaveBeenCalled());
    const shell = screen.getByRole("main", { name: "VibCut 工作台" });
    fireEvent.click(screen.getByTitle("折叠面板"));
    expect(shell).toHaveClass("is-side-panel-collapsed");
    expect(screen.queryByLabelText("功能面板")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle("设置"));
    expect(shell).not.toHaveClass("is-side-panel-collapsed");
    expect(screen.getByRole("region", { name: "设置面板" })).toBeInTheDocument();
  });

  it("updates project cloud AI from settings and shows the exact privacy disclosure", async () => {
    const project = createProject("project-privacy", "隐私项目");
    useProjectStore.setState({ currentProject: project });
    window.vibcut!.projects.updateSettings = vi.fn().mockResolvedValue({
      ...project,
      settings: { ...project.settings, cloudAiEnabled: false }
    });

    render(<WorkbenchShell />);
    fireEvent.click(screen.getByTitle("设置"));

    expect(screen.getByText(
      "将发送字幕文本、时间戳、剪辑目标和 Skill 规则；不会发送视频或音频"
    )).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "允许当前项目使用云 AI" }));

    await waitFor(() => expect(window.vibcut?.projects.updateSettings).toHaveBeenCalledWith({
      projectId: "project-privacy",
      settings: { cloudAiEnabled: false }
    }));
  });

  it("switches the review panel between media, transcript, and suggestions", async () => {
    render(<WorkbenchShell />);

    await waitFor(() => expect(screen.getByRole("region", { name: "素材导入" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("tab", { name: "字幕" }));
    expect(screen.getByRole("region", { name: "字幕稿" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "建议" }));
    expect(screen.getByRole("region", { name: "剪辑建议" })).toBeInTheDocument();
  });

  it("confirms before deleting project files from the start screen", async () => {
    const project = {
      id: "project-1",
      name: "测试项目",
      projectPath: "/tmp/project-1",
      settings: { targetAspectRatio: "16:9" as const, cloudAiEnabled: true },
      createdAt: 1,
      updatedAt: 1
    };
    window.vibcut!.projects.listRecent = vi.fn().mockResolvedValue([project]);
    window.vibcut!.projects.delete = vi.fn().mockResolvedValue(undefined);

    render(<WorkbenchShell />);

    await waitFor(() => expect(screen.getByText("测试项目")).toBeInTheDocument());
    fireEvent.click(screen.getByTitle("删除项目文件"));

    expect(window.confirm).toHaveBeenCalledWith(
      "确认删除「测试项目」的 VibCut 项目文件？原始素材不会被删除。"
    );
    await waitFor(() =>
      expect(window.vibcut?.projects.delete).toHaveBeenCalledWith({
        projectId: "project-1",
        deleteFiles: true
      })
    );
  });

  it("uses the selected aspect ratio when creating a project", async () => {
    window.vibcut!.projects.create = vi.fn().mockResolvedValue({
      id: "project-2",
      name: "未命名项目",
      projectPath: "/tmp/project-2",
      settings: { targetAspectRatio: "9:16", cloudAiEnabled: true },
      createdAt: 1,
      updatedAt: 1
    });

    render(<WorkbenchShell />);

    await waitFor(() => expect(window.vibcut?.projects.listRecent).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "9:16" }));
    fireEvent.click(screen.getByRole("button", { name: "新建本地项目" }));

    await waitFor(() =>
      expect(window.vibcut?.projects.create).toHaveBeenCalledWith({
        settings: { targetAspectRatio: "9:16" }
      })
    );
  });

  it("shows an error when the file picker fails", async () => {
    window.vibcut!.media.selectImportFiles = vi.fn().mockRejectedValue(new Error("选择失败"));

    render(<WorkbenchShell />);
    fireEvent.click(screen.getByRole("button", { name: "选择文件" }));

    await waitFor(() => expect(screen.getByText("选择失败")).toBeInTheDocument());
    expect(useMediaStore.getState().status).toBe("error");
  });

  it("removes an imported asset from the current project", async () => {
    const project = createProject("project-3", "素材项目");
    const asset = createAsset("asset-1", project.id, "source.mp4");
    useProjectStore.setState({ currentProject: project });
    window.vibcut!.media.listProjectAssets = vi.fn().mockResolvedValue([asset]);

    render(<WorkbenchShell />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "从项目移除 source.mp4" })).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: "从项目移除 source.mp4" }));

    await waitFor(() =>
      expect(window.vibcut?.media.removeAsset).toHaveBeenCalledWith({
        projectId: "project-3",
        assetId: "asset-1"
      })
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "从项目移除 source.mp4" })).not.toBeInTheDocument()
    );
  });

  it("loads assets for the current project and ignores a stale project response", async () => {
    const projectA = createProject("project-a", "项目 A");
    const projectB = createProject("project-b", "项目 B");
    const assetA = createAsset("asset-a", projectA.id, "a.mp4");
    const assetB = createAsset("asset-b", projectB.id, "b.mp4");
    let resolveProjectA: (assets: MediaAssetSummary[]) => void = () => undefined;

    window.vibcut!.media.listProjectAssets = vi.fn(
      (projectId: string): Promise<MediaAssetSummary[]> => {
        if (projectId === projectA.id) {
          return new Promise<MediaAssetSummary[]>((resolve) => {
            resolveProjectA = resolve;
          });
        }

        return Promise.resolve([assetB]);
      }
    );
    useProjectStore.setState({ currentProject: projectA });
    render(<WorkbenchShell />);

    act(() => {
      useProjectStore.setState({ currentProject: projectB });
    });

    await waitFor(() => expect(screen.getAllByText("b.mp4").length).toBeGreaterThan(0));
    act(() => resolveProjectA([assetA]));

    await waitFor(() => expect(screen.queryAllByText("a.mp4")).toHaveLength(0));
    expect(window.vibcut?.media.listProjectAssets).toHaveBeenCalledWith("project-a");
    expect(window.vibcut?.media.listProjectAssets).toHaveBeenCalledWith("project-b");
  });

  it("ignores the first response when switching from A to B and back to A", async () => {
    const projectA = createProject("project-a", "项目 A");
    const projectB = createProject("project-b", "项目 B");
    const oldAssetA = createAsset("asset-a-old", projectA.id, "a-old.mp4");
    const newAssetA = createAsset("asset-a-new", projectA.id, "a-new.mp4");
    let projectACallCount = 0;
    let resolveOldProjectA: (assets: MediaAssetSummary[]) => void = () => undefined;

    window.vibcut!.media.listProjectAssets = vi.fn(
      (projectId: string): Promise<MediaAssetSummary[]> => {
        if (projectId === projectB.id) {
          return Promise.resolve([]);
        }

        projectACallCount += 1;
        if (projectACallCount === 1) {
          return new Promise<MediaAssetSummary[]>((resolve) => {
            resolveOldProjectA = resolve;
          });
        }

        return Promise.resolve([newAssetA]);
      }
    );
    useProjectStore.setState({ currentProject: projectA });
    render(<WorkbenchShell />);

    act(() => {
      useProjectStore.setState({ currentProject: projectB });
    });
    act(() => {
      useProjectStore.setState({ currentProject: projectA });
    });

    await waitFor(() => expect(screen.getAllByText("a-new.mp4").length).toBeGreaterThan(0));
    act(() => resolveOldProjectA([oldAssetA]));

    await waitFor(() => expect(screen.queryAllByText("a-old.mp4")).toHaveLength(0));
    expect(screen.getAllByText("a-new.mp4").length).toBeGreaterThan(0);
  });

  it("clears loaded assets when the current project is deleted", async () => {
    const project = createProject("project-delete", "待删除项目");
    const asset = createAsset("asset-delete", project.id, "delete.mp4");
    useProjectStore.setState({ currentProject: project });
    window.vibcut!.media.listProjectAssets = vi.fn().mockResolvedValue([asset]);

    render(<WorkbenchShell />);
    await waitFor(() => expect(screen.getAllByText("delete.mp4").length).toBeGreaterThan(0));

    act(() => {
      useProjectStore.setState({ currentProject: null });
    });

    await waitFor(() => expect(screen.queryAllByText("delete.mp4")).toHaveLength(0));
    expect(useMediaStore.getState().assets).toEqual([]);
  });

});
