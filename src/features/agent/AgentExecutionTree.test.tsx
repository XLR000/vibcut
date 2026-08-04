import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AgentRunSummary } from "../../shared/agent/types";
import { AgentExecutionTree } from "./AgentExecutionTree";

describe("AgentExecutionTree", () => {
  it("expands the actual Skill invocation details", () => {
    render(
      <AgentExecutionTree
        onCancel={vi.fn()}
        onRetry={vi.fn()}
        run={run}
      />
    );

    const disclosure = screen.getByText("查看 Skill 调用详情");
    fireEvent.click(disclosure);

    expect(disclosure.closest("details")).toHaveAttribute("open");
    expect(screen.getByText("内置口播粗剪")).toBeInTheDocument();
    expect(screen.getByText("少删例子")).toBeInTheDocument();
    expect(screen.getAllByText("使用内置口播粗剪 Skill")).toHaveLength(2);
  });
});

const run: AgentRunSummary = {
  id: "run-1",
  projectId: "project-1",
  mediaAssetId: "video-1",
  transcriptId: "transcript-1",
  instruction: "少删例子",
  providerType: null,
  skillName: "内置口播粗剪",
  status: "succeeded",
  errorMessage: null,
  createdAt: 1,
  updatedAt: 2,
  completedAt: 2,
  steps: [{
    id: "step-skill",
    runId: "run-1",
    key: "skill",
    label: "选择 Skill",
    status: "succeeded",
    message: "使用内置口播粗剪 Skill",
    position: 1,
    startedAt: 1,
    endedAt: 2
  }]
};
