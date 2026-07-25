import { describe, expect, it, vi } from "vitest";
import { MediaTaskQueue } from "./mediaTaskQueue";

const input = { projectId: "project-1", assetId: "asset-1" };

describe("MediaTaskQueue", () => {
  it("publishes progress and succeeds with a preview path", async () => {
    const queue = new MediaTaskQueue();
    const listener = vi.fn();
    queue.subscribe(listener);

    const task = queue.start(input, async ({ update }) => {
      update(50, "处理中");
      return {
        previewPath: "/tmp/preview.mp4",
        previewUrl: "vibcut-media://preview/asset-1"
      };
    });

    await waitForTask(queue, task.id, "succeeded");
    expect(queue.getPreviewPathForAsset(input.assetId)).toBe("/tmp/preview.mp4");
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ progress: 50 }));
  });

  it("keeps a failed task available for retry feedback", async () => {
    const queue = new MediaTaskQueue();
    const task = queue.start(input, async () => {
      throw new Error("转码失败");
    });

    const failed = await waitForTask(queue, task.id, "failed");
    expect(failed.errorMessage).toBe("转码失败");
    expect(queue.getPreviewPathForAsset(input.assetId)).toBeNull();
  });

  it("cancels a running task", async () => {
    const queue = new MediaTaskQueue();
    const task = queue.start(
      input,
      ({ signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        })
    );

    const cancelled = queue.cancel(task.id);

    expect(cancelled.status).toBe("cancelled");
    await Promise.resolve();
    expect(queue.list(input.projectId)[0]?.status).toBe("cancelled");
  });

  it("runs only one media task at a time", async () => {
    const queue = new MediaTaskQueue();
    let finishFirst: () => void = () => undefined;
    const secondExecutor = vi.fn(async () => ({
      previewPath: "/tmp/second.mp4",
      previewUrl: "vibcut-media://preview/asset-2"
    }));
    const first = queue.start(
      input,
      () =>
        new Promise((resolve) => {
          finishFirst = () =>
            resolve({
              previewPath: "/tmp/first.mp4",
              previewUrl: "vibcut-media://preview/asset-1"
            });
        })
    );
    queue.start({ projectId: "project-1", assetId: "asset-2" }, secondExecutor);

    expect(secondExecutor).not.toHaveBeenCalled();
    finishFirst();
    await waitForTask(queue, first.id, "succeeded");
    await waitForCall(secondExecutor);
  });
});

async function waitForTask(
  queue: MediaTaskQueue,
  taskId: string,
  status: "succeeded" | "failed"
) {
  for (let index = 0; index < 20; index += 1) {
    const task = queue.list(input.projectId).find((item) => item.id === taskId);
    if (task?.status === status) {
      return task;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`Task did not reach ${status}`);
}

async function waitForCall(mock: ReturnType<typeof vi.fn>) {
  for (let index = 0; index < 20; index += 1) {
    if (mock.mock.calls.length > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Executor was not called");
}
