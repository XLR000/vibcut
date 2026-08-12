import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ProviderCommandFixture,
  observeOperation
} from "../../../tests/helpers/providerCommandRunnerFixture";

let fixture: ProviderCommandFixture;

beforeEach(() => {
  fixture = new ProviderCommandFixture();
});

afterEach(async () => {
  await fixture.cleanup();
});

describe("provider command forced termination", () => {
  it("uses SIGKILL after the fallback window when a cancelled child ignores SIGTERM", async () => {
    const resistant = fixture.writeSigtermIgnoringFixture();
    const run = fixture.createRunner({}, 40);
    const controller = new AbortController();
    const operation = run(fixture.commandInput({ signal: controller.signal }));
    const outcome = observeOperation(operation);
    let pid: number | null = null;

    try {
      pid = Number(await fixture.waitForFile(resistant.pidPath));
      fixture.trackPid(pid);
      const startedAt = Date.now();

      controller.abort();

      await expect(outcome).resolves.toMatchObject({
        status: "rejected",
        reason: { kind: "cancelled" }
      });
      const elapsedMs = Date.now() - startedAt;
      await fixture.waitFor(() => fs.existsSync(resistant.sigtermPath), "fixture to observe SIGTERM");
      await fixture.waitFor(() => !fixture.isProcessAlive(pid!), "fixture to exit after SIGKILL");

      expect(elapsedMs).toBeGreaterThanOrEqual(40);
      expect(elapsedMs).toBeLessThan(2_000);
    } finally {
      controller.abort();
      await outcome;
      await fixture.cleanupProcessFromFile(resistant.pidPath, pid);
    }
  });

  it("uses SIGKILL after the fallback window when a timed-out child ignores SIGTERM", async () => {
    const resistant = fixture.writeSigtermIgnoringFixture();
    const run = fixture.createRunner({}, 40);
    const controller = new AbortController();
    const operation = run(fixture.commandInput({ timeoutMs: 1_500, signal: controller.signal }));
    const outcome = observeOperation(operation);
    let pid: number | null = null;

    try {
      pid = Number(await fixture.waitForFile(resistant.pidPath));
      fixture.trackPid(pid);

      await expect(outcome).resolves.toMatchObject({
        status: "rejected",
        reason: { kind: "timeout" }
      });
      await fixture.waitFor(() => fs.existsSync(resistant.sigtermPath), "fixture to observe SIGTERM");
      await fixture.waitFor(() => !fixture.isProcessAlive(pid!), "fixture to exit after SIGKILL");
    } finally {
      controller.abort();
      await outcome;
      await fixture.cleanupProcessFromFile(resistant.pidPath, pid);
    }
  });
});
