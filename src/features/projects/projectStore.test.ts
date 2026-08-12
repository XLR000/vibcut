import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VibCutApi } from "../../shared/ipc/types";
import { useProjectStore } from "./projectStore";

const project = {
  id: "project-1",
  name: "Privacy",
  projectPath: "/tmp/project-1",
  settings: { targetAspectRatio: "16:9" as const, cloudAiEnabled: false },
  createdAt: 1,
  updatedAt: 1
};

beforeEach(() => {
  useProjectStore.setState({
    currentProject: project,
    status: "ready",
    errorMessage: null
  });
  window.vibcut = {
    projects: {
      updateSettings: vi.fn().mockResolvedValue({
        ...project,
        settings: { ...project.settings, cloudAiEnabled: true },
        updatedAt: 2
      })
    }
  } as unknown as VibCutApi;
});

describe("projectStore cloud privacy", () => {
  it("persists cloud AI changes and uses the main-process project result", async () => {
    await useProjectStore.getState().setCloudAiEnabled(true);

    expect(window.vibcut?.projects.updateSettings).toHaveBeenCalledWith({
      projectId: project.id,
      settings: { cloudAiEnabled: true }
    });
    expect(useProjectStore.getState().currentProject).toEqual(expect.objectContaining({
      settings: expect.objectContaining({ cloudAiEnabled: true }),
      updatedAt: 2
    }));
  });

  it("reports persistence failures without changing the current project", async () => {
    window.vibcut!.projects.updateSettings = vi.fn().mockRejectedValue(new Error("保存失败"));

    await useProjectStore.getState().setCloudAiEnabled(true);

    expect(useProjectStore.getState()).toEqual(expect.objectContaining({
      currentProject: project,
      status: "error",
      errorMessage: "保存失败"
    }));
  });
});
