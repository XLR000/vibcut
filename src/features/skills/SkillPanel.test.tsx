import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillDetail } from "../../shared/skills/types";
import type { VibCutApi } from "../../shared/ipc/types";
import { SkillPanel } from "./SkillPanel";
import { useSkillStore } from "./skillStore";

const detail: SkillDetail = {
  id: "skill-1",
  name: "短视频重组",
  description: "重组口播表达",
  version: "1.0.0",
  sourceType: "archive",
  enabled: true,
  hasScripts: true,
  permissions: ["read_project_files", "shell"],
  fileAccesses: [
    { scope: "project_copy", mode: "read", path: "当前项目工作副本" },
    { scope: "skill_package", mode: "execute", path: "scripts/run.sh" }
  ],
  blockedActions: [],
  fileTree: ["SKILL.md", "scripts/run.sh"],
  content: "# 短视频重组\n\n保留核心观点。",
  createdAt: 1,
  updatedAt: 1
};

beforeEach(() => {
  useSkillStore.setState({ skills: [detail], selected: detail, status: "ready", errorMessage: null });
  window.vibcut = {
    skills: {
      list: vi.fn().mockResolvedValue([detail]),
      import: vi.fn().mockResolvedValue(null),
      getDetail: vi.fn().mockResolvedValue(detail),
      update: vi.fn().mockImplementation(({ enabled }) => Promise.resolve({ ...detail, enabled })),
      uninstall: vi.fn().mockResolvedValue(undefined)
    }
  } as unknown as VibCutApi;
});

describe("SkillPanel", () => {
  it("shows details, toggles availability, and confirms uninstall", async () => {
    render(<SkillPanel />);

    expect(screen.getByRole("region", { name: "短视频重组 详情" })).toHaveTextContent("scripts/run.sh");
    expect(screen.getAllByText("ZIP").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("checkbox"));
    await waitFor(() => expect(window.vibcut?.skills?.update).toHaveBeenCalledWith({ skillId: "skill-1", enabled: false }));

    fireEvent.click(screen.getByRole("button", { name: "卸载 Skill" }));
    expect(screen.getByText("历史调用记录会保留。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认卸载" }));
    await waitFor(() => expect(window.vibcut?.skills?.uninstall).toHaveBeenCalledWith("skill-1"));
    expect(useSkillStore.getState().skills).toEqual([]);
  });

  it("shows an import validation failure without adding a Skill", async () => {
    useSkillStore.setState({ skills: [], selected: null, status: "ready", errorMessage: null });
    vi.mocked(window.vibcut!.skills!.import).mockRejectedValue(new Error("Skill 包缺少根目录 SKILL.md"));
    render(<SkillPanel />);

    fireEvent.click(screen.getByRole("button", { name: "文件夹" }));

    await waitFor(() => expect(screen.getByText("Skill 包缺少根目录 SKILL.md")).toBeInTheDocument());
    expect(useSkillStore.getState().skills).toEqual([]);
  });
});
