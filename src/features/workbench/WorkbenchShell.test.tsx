import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkbenchShell } from "./WorkbenchShell";
import { useProjectStore } from "../projects/projectStore";
import { useMediaStore } from "../import/mediaStore";
import { useProviderStore } from "../providers/providerStore";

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
    pendingProviderType: null,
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
      listProjectAssets: vi.fn().mockResolvedValue([])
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
    expect(screen.getByTitle("Agent")).toBeInTheDocument();
    expect(screen.getByTitle("素材")).toBeInTheDocument();
    expect(screen.getByTitle("Skills")).toBeInTheDocument();
    expect(screen.getByTitle("导出")).toBeInTheDocument();
    expect(screen.getByTitle("设置")).toBeInTheDocument();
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
});
