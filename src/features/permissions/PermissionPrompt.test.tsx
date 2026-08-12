import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PermissionPrompt } from "./PermissionPrompt";

describe("PermissionPrompt", () => {
  it("shows the requested capabilities and returns a one-time decision", () => {
    const onDecision = vi.fn();
    render(<PermissionPrompt
      onDecision={onDecision}
      request={{
        id: "invocation-1",
        runId: "run-1",
        projectId: "project-1",
        mediaAssetId: "video-1",
        skillPackageId: "skill-1",
        skillName: "脚本节奏",
        triggerType: "explicit",
        status: "awaiting_permission",
        permissions: ["read_project_files", "write_project_files", "network", "shell"],
        fileAccesses: [
          { scope: "project_copy", mode: "read", path: "项目副本/talking-head.mp4" },
          { scope: "skill_output", mode: "write", path: "项目分析/Skill 输出/本次调用" },
          { scope: "skill_package", mode: "execute", path: "Skill 包/scripts/check.sh" }
        ],
        blockedActions: [],
        permissionGranted: null,
        scriptExecuted: false,
        scriptError: null,
        createdAt: 1,
        updatedAt: 1
      }}
    />);

    expect(screen.getByRole("region", { name: "Skill 权限确认" })).toHaveTextContent("访问网络");
    expect(screen.getByText("写入本次 Skill 独立输出目录")).toBeInTheDocument();
    expect(screen.getByText("项目副本/talking-head.mp4")).toBeInTheDocument();
    expect(screen.getByText("项目分析/Skill 输出/本次调用")).toBeInTheDocument();
    expect(screen.getByText("Skill 包/scripts/check.sh")).toBeInTheDocument();
    expect(screen.queryByText("写入当前项目副本")).not.toBeInTheDocument();
    expect(screen.getByText(/删除原素材和覆盖源文件始终禁止/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "允许本次" }));
    expect(onDecision).toHaveBeenCalledWith(true);
  });
});
