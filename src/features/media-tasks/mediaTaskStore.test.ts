import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaTaskSummary } from "../../shared/media/types";
import { useMediaTaskStore } from "./mediaTaskStore";

beforeEach(() => {
  useMediaTaskStore.setState({
    tasks: [],
    projectId: null,
    status: "idle",
    errorMessage: null
  });
});

describe("mediaTaskStore", () => {
  it("ignores updates from a project that is no longer active", () => {
    useMediaTaskStore.setState({ projectId: "project-b", status: "ready" });

    useMediaTaskStore.getState().applyUpdate(createTask("project-a"));

    expect(useMediaTaskStore.getState().tasks).toEqual([]);
  });

  it("ignores a stale task-list response after switching projects", async () => {
    let resolveProjectA: (tasks: MediaTaskSummary[]) => void = () => undefined;
    window.vibcut = {
      mediaTasks: {
        list: vi.fn((projectId: string) =>
          projectId === "project-a"
            ? new Promise<MediaTaskSummary[]>((resolve) => {
                resolveProjectA = resolve;
              })
            : Promise.resolve([createTask("project-b")])
        ),
        start: vi.fn(),
        cancel: vi.fn(),
        onUpdated: vi.fn().mockReturnValue(() => undefined)
      }
    } as unknown as Window["vibcut"];

    const firstLoad = useMediaTaskStore.getState().load("project-a");
    await useMediaTaskStore.getState().load("project-b");
    resolveProjectA([createTask("project-a")]);
    await firstLoad;

    expect(useMediaTaskStore.getState().projectId).toBe("project-b");
    expect(useMediaTaskStore.getState().tasks).toEqual([createTask("project-b")]);
  });
});

function createTask(projectId: string): MediaTaskSummary {
  return {
    id: `task-${projectId}`,
    projectId,
    assetId: `asset-${projectId}`,
    type: "prepare-preview",
    status: "succeeded",
    progress: 100,
    message: "预览已就绪",
    errorMessage: null,
    previewUrl: `vibcut-media://preview/asset-${projectId}`,
    createdAt: 1,
    updatedAt: 1
  };
}
