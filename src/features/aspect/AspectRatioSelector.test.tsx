import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VibCutApi } from "../../shared/ipc/types";
import { useMediaStore } from "../import/mediaStore";
import { useProjectStore } from "../projects/projectStore";
import { AspectRatioSelector } from "./AspectRatioSelector";
import { useCropSettingsStore } from "./cropSettingsStore";

const project = {
  id: "project-1",
  name: "比例",
  projectPath: "/tmp/project-1",
  settings: { targetAspectRatio: "16:9" as const, cloudAiEnabled: true },
  createdAt: 1,
  updatedAt: 1
};

beforeEach(() => {
  useProjectStore.setState({ currentProject: project, draftTargetAspectRatio: "16:9" });
  useMediaStore.setState({
    assets: [{
      id: "video-1",
      projectId: "project-1",
      sourcePath: "/tmp/source.mp4",
      workingCopyPath: "/tmp/project-1/source.mp4",
      fileName: "source.mp4",
      fileType: "video",
      mimeType: "video/mp4",
      sizeBytes: 1,
      durationMs: 1_000,
      width: 1920,
      height: 1080,
      createdAt: 1
    }],
    status: "ready",
    errorMessage: null
  });
  useCropSettingsStore.setState({
    projectId: "project-1",
    mediaAssetId: "video-1",
    status: "ready",
    errorMessage: null,
    settings: {
      id: "crop-1",
      projectId: "project-1",
      mediaAssetId: "video-1",
      aspectRatio: "16:9",
      cropX: 0.5,
      cropY: 0.5,
      cropScale: 1,
      updatedAt: 1
    }
  });
  window.vibcut = {
    projects: {
      updateSettings: vi.fn().mockImplementation(({ settings }) =>
        Promise.resolve({ ...project, settings: { ...project.settings, ...settings }, updatedAt: 2 })
      )
    },
    cropSettings: {
      update: vi.fn().mockImplementation((input) => Promise.resolve({
        ...useCropSettingsStore.getState().settings!,
        ...input,
        updatedAt: 2
      }))
    }
  } as unknown as VibCutApi;
});

describe("AspectRatioSelector", () => {
  it("persists ratio and framing controls", async () => {
    render(<AspectRatioSelector />);
    fireEvent.click(screen.getByRole("button", { name: "9:16" }));

    await waitFor(() => expect(window.vibcut?.cropSettings?.update).toHaveBeenCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1",
      aspectRatio: "9:16"
    }));
    expect(window.vibcut?.projects.updateSettings).toHaveBeenCalledWith({
      projectId: "project-1",
      settings: { targetAspectRatio: "9:16" }
    });

    fireEvent.change(screen.getByRole("slider", { name: "主体水平位置" }), {
      target: { value: "0.72" }
    });
    await waitFor(() => expect(window.vibcut?.cropSettings?.update).toHaveBeenLastCalledWith({
      projectId: "project-1",
      mediaAssetId: "video-1",
      cropX: 0.72
    }));
  });
});
