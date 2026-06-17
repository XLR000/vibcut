import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkbenchShell } from "./WorkbenchShell";
import { useProjectStore } from "../projects/projectStore";

beforeEach(() => {
  useProjectStore.setState({
    currentProject: null,
    recentProjects: [],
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
    expect(screen.getByRole("region", { name: "轻量时间线" })).toHaveTextContent("视频结果");
    expect(screen.getByRole("region", { name: "轻量时间线" })).toHaveTextContent("字幕");
  });
});
