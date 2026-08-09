import { describe, expect, it, vi } from "vitest";
import type { CommandResult, ProviderCommandRunner } from "./providerCommandRunner";
import { ProviderCommandError } from "./providerCommandRunner";
import { ProviderDetectionService } from "./providerDetectionService";

const successfulCommand: CommandResult = { exitCode: 0, stdout: "authenticated", stderr: "" };

describe("ProviderDetectionService", () => {
  it("detects an authenticated Codex CLI with login status", async () => {
    const runCommand = vi.fn<ProviderCommandRunner>().mockResolvedValue(successfulCommand);
    const service = new ProviderDetectionService({ runCommand, cwd: "/private/tmp/vibcut" });

    await expect(service.detectCodex()).resolves.toEqual({ status: "connected" });
    expect(runCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: "codex",
      args: ["login", "status"],
      cwd: "/private/tmp/vibcut",
      timeoutMs: 5_000
    }));
  });

  it("maps a Codex authentication failure to not configured without its credential text", async () => {
    const credential = "private-credential-material";
    const runCommand = vi.fn<ProviderCommandRunner>().mockRejectedValue(
      new ProviderCommandError("failed", "nonzero_exit")
    );
    const service = new ProviderDetectionService({ runCommand });

    const status = await service.detectCodex();

    expect(status).toEqual({ status: "not_configured" });
    expect(JSON.stringify(status)).not.toContain(credential);
  });

  it("uses Claude auth status independently and maps command-not-found to unavailable", async () => {
    const runCommand = vi.fn<ProviderCommandRunner>(async (input) => {
      if (input.command === "codex") return successfulCommand;
      throw new ProviderCommandError("unavailable", "claude command not found");
    });
    const service = new ProviderDetectionService({ runCommand });

    await expect(service.detectCodex()).resolves.toEqual({ status: "connected" });
    await expect(service.detectClaudeCode()).resolves.toEqual({ status: "unavailable" });
    expect(runCommand).toHaveBeenLastCalledWith(expect.objectContaining({
      command: "claude",
      args: ["auth", "status"],
      timeoutMs: 5_000
    }));
  });

  it("returns error when Claude does not support the auth status command", async () => {
    const runCommand = vi.fn<ProviderCommandRunner>().mockRejectedValue(
      new ProviderCommandError("failed", "unsupported_command")
    );
    const service = new ProviderDetectionService({ runCommand });

    await expect(service.detectClaudeCode()).resolves.toEqual({ status: "error" });
  });

  it("returns not configured when Claude auth status exits non-zero", async () => {
    const runCommand = vi.fn<ProviderCommandRunner>().mockRejectedValue(
      new ProviderCommandError("failed", "nonzero_exit")
    );
    const service = new ProviderDetectionService({ runCommand });

    await expect(service.detectClaudeCode()).resolves.toEqual({ status: "not_configured" });
  });

  it("maps an unexpected Claude command failure to a redacted error state", async () => {
    const credential = "private-credential-material";
    const runCommand = vi.fn<ProviderCommandRunner>().mockRejectedValue(
      new ProviderCommandError("timeout")
    );
    const service = new ProviderDetectionService({ runCommand });

    const status = await service.detectClaudeCode();

    expect(status).toEqual({ status: "error" });
    expect(JSON.stringify(status)).not.toContain(credential);
  });
});
