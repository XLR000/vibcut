import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkbenchShell } from "./WorkbenchShell";
import { useProjectStore } from "../projects/projectStore";
import { useMediaStore } from "../import/mediaStore";
import { useProviderStore } from "../providers/providerStore";
import type { MediaAssetSummary } from "../../shared/media/types";
import type { ProviderConfigSummary } from "../../shared/providers/types";

beforeEach(() => {
  useProjectStore.setState({
    currentProject: null,
    draftTargetAspectRatio: "16:9",
    recentProjects: [],
    status: "idle",
    errorMessage: null
  });
  useMediaStore.setState({ assets: [], status: "idle", errorMessage: null });
  useProviderStore.setState({
    providers: [],
    status: "idle",
    errorMessage: null
  });

  window.vibcut = {
    getAppStatus: vi.fn(),
    projects: {
      create: vi.fn(),
      open: vi.fn(),
      listRecent: vi.fn().mockResolvedValue([]),
      removeRecent: vi.fn(),
      delete: vi.fn()
    },
    media: {
      selectImportFiles: vi.fn().mockResolvedValue({ filePaths: [] }),
      importFiles: vi.fn().mockResolvedValue([]),
      listProjectAssets: vi.fn().mockResolvedValue([]),
      removeAsset: vi.fn().mockResolvedValue(undefined)
    },
    providers: {
      list: vi.fn().mockResolvedValue([
        {
          id: "Codex",
          providerType: "Codex",
          displayName: "Codex",
          authStatus: "not_configured",
          modelId: null,
          reasoningLevel: null,
          isDefault: false,
          createdAt: 0,
          updatedAt: 0
        }
      ]),
      saveDefault: vi.fn()
    }
  };
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WorkbenchShell", () => {
  it("renders the required rail entries and lightweight timeline", async () => {
    render(<WorkbenchShell />);

    await waitFor(() => expect(window.vibcut?.projects.listRecent).toHaveBeenCalled());
    await waitFor(() => expect(window.vibcut?.providers.list).toHaveBeenCalled());
    expect(screen.getByRole("navigation", { name: "主导航" })).toBeInTheDocument();
    expect(screen.getByTitle("Agent（当前面板）")).toBeDisabled();
    expect(screen.getByTitle("素材（暂未开放）")).toBeDisabled();
    expect(screen.getByTitle("Skills（暂未开放）")).toBeDisabled();
    expect(screen.getByTitle("导出（暂未开放）")).toBeDisabled();
    expect(screen.getByTitle("设置（暂未开放）")).toBeDisabled();
    expect(screen.getByTitle("折叠面板（暂未开放）")).toBeDisabled();
    expect(screen.getByTitle("播放（暂未开放）")).toBeDisabled();
    expect(screen.getByTitle("适配预览（暂未开放）")).toBeDisabled();
    expect(screen.getByTitle("撤销（暂未开放）")).toBeDisabled();
    expect(screen.getByRole("region", { name: "素材导入" })).toHaveTextContent("MP4 / MOV");
    expect(screen.getByRole("region", { name: "Provider 设置" })).toHaveTextContent("Codex");
    expect(screen.getByLabelText("Provider 状态")).toHaveTextContent("Codex 未配置");
    expect(screen.getByRole("region", { name: "画面比例" })).toHaveTextContent("9:16");
    expect(screen.getByRole("button", { name: "等待素材分析" })).toBeDisabled();
    expect(screen.getByRole("region", { name: "轻量时间线" })).toHaveTextContent("视频结果");
    expect(screen.getByRole("region", { name: "轻量时间线" })).toHaveTextContent("字幕");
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

    await waitFor(() => expect(screen.getByText("b.mp4")).toBeInTheDocument());
    act(() => resolveProjectA([assetA]));

    await waitFor(() => expect(screen.queryByText("a.mp4")).not.toBeInTheDocument());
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

    await waitFor(() => expect(screen.getByText("a-new.mp4")).toBeInTheDocument());
    act(() => resolveOldProjectA([oldAssetA]));

    await waitFor(() => expect(screen.queryByText("a-old.mp4")).not.toBeInTheDocument());
    expect(screen.getByText("a-new.mp4")).toBeInTheDocument();
  });

  it("clears loaded assets when the current project is deleted", async () => {
    const project = createProject("project-delete", "待删除项目");
    const asset = createAsset("asset-delete", project.id, "delete.mp4");
    useProjectStore.setState({ currentProject: project });
    window.vibcut!.media.listProjectAssets = vi.fn().mockResolvedValue([asset]);

    render(<WorkbenchShell />);
    await waitFor(() => expect(screen.getByText("delete.mp4")).toBeInTheDocument());

    act(() => {
      useProjectStore.setState({ currentProject: null });
    });

    await waitFor(() => expect(screen.queryByText("delete.mp4")).not.toBeInTheDocument());
    expect(useMediaStore.getState().assets).toEqual([]);
  });

  it("keeps provider auth status truthful while saving the default", async () => {
    const savedProvider: ProviderConfigSummary = {
      id: "Codex",
      providerType: "Codex",
      displayName: "Codex",
      authStatus: "not_configured",
      modelId: null,
      reasoningLevel: null,
      isDefault: true,
      createdAt: 0,
      updatedAt: 1
    };
    let resolveSave: (provider: ProviderConfigSummary) => void = () => undefined;
    window.vibcut!.providers.saveDefault = vi.fn(
      () =>
        new Promise<ProviderConfigSummary>((resolve) => {
          resolveSave = resolve;
        })
    );

    render(<WorkbenchShell />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Codex 未配置" })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole("button", { name: "Codex 未配置" }));

    await waitFor(() => expect(screen.getByText("保存中")).toBeInTheDocument());
    expect(screen.getByLabelText("Provider 状态")).toHaveTextContent("Codex 未配置");
    expect(screen.getByLabelText("Provider 状态")).not.toHaveTextContent("连接中");

    act(() => resolveSave(savedProvider));
    await waitFor(() => expect(screen.queryByText("保存中")).not.toBeInTheDocument());
  });
});

function createProject(id: string, name: string) {
  return {
    id,
    name,
    projectPath: `/tmp/${id}`,
    settings: { targetAspectRatio: "16:9" as const, cloudAiEnabled: true },
    createdAt: 1,
    updatedAt: 1
  };
}

function createAsset(id: string, projectId: string, fileName: string) {
  return {
    id,
    projectId,
    sourcePath: `/tmp/${fileName}`,
    workingCopyPath: `/tmp/${projectId}/media/${id}.mp4`,
    fileName,
    fileType: "video" as const,
    mimeType: "video/mp4",
    sizeBytes: 10,
    durationMs: null,
    createdAt: 1
  };
}
