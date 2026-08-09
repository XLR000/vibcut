# Task 3 Report: CLI Detection and Bounded Command Runner

## Scope

Completed only Task 3. No provider analysis adapter, IPC wiring, credential vault change, or provider configuration behavior was added.

## Files

- `electron/services/providers/providerCommandRunner.ts`
  - Adds structured `spawn` execution for the explicit `codex login status` and `claude auth status` allowlist.
  - Uses `shell: false`, argument arrays, an absolute working directory, and a minimal inherited environment (`HOME`, locale, `PATH`, `TMPDIR`).
  - Enforces a 60-second maximum timeout and a combined stdout/stderr cap of 1,048,576 bytes.
  - Cancels with SIGTERM and schedules SIGKILL after two seconds. It returns only bounded output and redacts stdin plus credential-like values from non-zero-exit errors.
- `electron/services/providers/providerCommandRunner.test.ts`
  - Uses temporary executable fixtures to cover stdin delivery, cancellation, timeout, non-zero redaction, and output-cap termination.
- `electron/services/providers/providerDetectionService.ts`
  - Adds independent Codex and Claude CLI detection with injected runner support.
  - Maps successful checks to `connected`, failed authentication checks to `not_configured`, command-not-found to `unavailable`, and timeout/cancellation/output-limit/unknown failures to `error`.
  - Returns status-only values without passing through raw CLI errors.
- `electron/services/providers/providerDetectionService.test.ts`
  - Covers Codex `login status`, Claude `auth status`, independent results, unavailable mapping, and credential-safe statuses.

## TDD Evidence

1. Runner RED: `pnpm exec vitest run electron/services/providers/providerCommandRunner.test.ts` failed because `./providerCommandRunner` did not exist.
2. Runner GREEN: targeted tests passed after the implementation.
3. Detection RED: `pnpm exec vitest run electron/services/providers/providerDetectionService.test.ts` failed because `./providerDetectionService` did not exist.
4. Detection GREEN: both targeted files passed with 9 tests.

## Verification

- `pnpm exec vitest run electron/services/providers/providerCommandRunner.test.ts electron/services/providers/providerDetectionService.test.ts`: 2 files, 9 tests passed.
- `pnpm exec vitest run`: 60 files, 235 tests passed.
- `pnpm typecheck`: passed for renderer and Electron TypeScript projects.
- `pnpm audit:credentials`: passed with no plaintext API key or token finding.
- `git diff --check`: passed before commit.

## Commit

- `04421f3 feat: detect local agent runtimes`

## Risks / Follow-up

- The task brief requires Claude `auth status`; current Claude CLI releases may not expose this subcommand consistently. Under this bounded implementation, an unsupported but installed Claude binary reports `not_configured` rather than triggering any undeclared fallback command. Resolve the exact supported authentication probe before the provider-configuration phase.
- The command allowlist intentionally contains only Task 3 detection commands. Task 6 must extend it through its own reviewed tests before it can run Codex `exec` or Claude print mode.
