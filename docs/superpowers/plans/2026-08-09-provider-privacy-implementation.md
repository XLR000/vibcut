# Provider and Privacy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace VibCut's placeholder Provider controls with working Codex CLI, Claude Code CLI, Qwen Bailian Responses API, custom Responses API, encrypted BYOK storage, and a project-level cloud privacy gate.

**Architecture:** Electron main owns credentials, Provider detection, network/CLI execution, response validation, and project privacy enforcement. Renderer receives only redacted configuration summaries and invokes typed IPC actions. Agent Runtime merges strict model detections with existing local detections; media execution remains deterministic and local.

**Tech Stack:** Electron 42.4.1 `safeStorage`, Node `fetch` and `child_process`, SQLite/Drizzle, Zod 4, React 19, Zustand, Vitest, Playwright Electron.

## Global Constraints

- macOS 13+ and Electron 42.4.1 remain the supported desktop baseline.
- Cloud analysis sends only transcript text, timestamps, instruction, Skill text, and local detection summaries; never video or audio.
- New projects default `cloudAiEnabled` to `false`; existing persisted values remain unchanged.
- API keys never enter SQLite, project files, renderer state, logs, test output, or IPC return values.
- Third-party v1 supports OpenAI-compatible Responses API only; DeepSeek/Kimi Chat Completions remain out of scope.
- Every production behavior begins with a failing test and ends with targeted plus full regression tests.
- No task may weaken source-media protection, risk defaults, or the user-confirmation gate.

---

## File Map

**Create**

- `electron/security/providerCredentialVault.ts`: safeStorage-backed encrypted credential persistence.
- `electron/services/providers/providerCommandRunner.ts`: cancellable, bounded CLI process execution.
- `electron/services/providers/providerDetectionService.ts`: Codex/Claude installation and login detection.
- `electron/services/providers/responsesClient.ts`: Responses API request, timeout, redacted errors, and output extraction.
- `electron/services/agent/modelDetectionParser.ts`: strict JSON detection validation and local/model merge.
- `electron/services/agent/codexProviderAdapter.ts`: Codex CLI structured analysis adapter.
- `electron/services/agent/claudeCodeProviderAdapter.ts`: Claude Code print-mode analysis adapter.
- `electron/services/agent/responsesProviderAdapter.ts`: BYOK Responses API analysis adapter.
- matching `*.test.ts` files beside each new service.
- `tests/e2e/provider-privacy.spec.ts`: mock Responses server and Electron privacy/configuration loop.

**Modify**

- `electron/db/schema.ts`, `electron/db/migrations.ts`, `electron/db/client.ts`: redacted Provider metadata and idempotent existing-database migration.
- `src/shared/providers/types.ts`: Provider preset, connection, configuration, test, and credential-clear contracts.
- `src/shared/ipc/channels.ts`, `src/shared/ipc/types.ts`, `electron/preload.ts`: typed Provider actions.
- `electron/services/providerConfigService.ts`: config persistence, status refresh, credential lifecycle, and runtime resolution.
- `electron/ipc/providerHandlers.ts`, `electron/main.ts`: validation and production wiring.
- `electron/services/agent/providerAdapters.ts`, `agentRuntime.ts`, `agentRunService.ts`: real adapters and project cloud gate.
- `electron/services/projectService.ts`, `src/features/projects/projectStore.ts`: privacy default and update action.
- `src/features/providers/providerStore.ts`, `ProviderSetupPanel.tsx`, tests, and `src/styles/workbench-shell.css`: real settings UI.
- `tests/package/verifyPackagedApp.ts`, `DEV-PLAN.md`: packaged smoke and completion evidence.

---

### Task 1: Provider Metadata and Idempotent Migration

**Files:**
- Modify: `electron/db/schema.ts`
- Modify: `electron/db/migrations.ts`
- Modify: `electron/db/client.ts`
- Modify: `src/shared/providers/types.ts`
- Test: `electron/db/providerMigration.test.ts`

**Interfaces:**
- Produces `ProviderPreset = "codex-cli" | "claude-code-cli" | "qwen-bailian" | "custom-responses"`.
- Extends `ProviderConfigSummary` with `preset`, `baseUrl`, `lastError`, and `credentialConfigured`.
- Extends `ProviderAuthStatus` with `unavailable`; Provider rows are identified by preset so Qwen and custom Responses coexist under `ThirdPartyAPI`.
- Produces `migrateProviderConfigColumns(sqlite: Database.Database): void`.

- [ ] **Step 1: Write the failing migration test**

Create a legacy `provider_configs` table, call `createAppDatabase`, and assert `PRAGMA table_info(provider_configs)` contains `provider_preset`, `base_url`, `last_error`, and `credential_configured`; assert the legacy row survives with `credential_configured = 0`.

- [ ] **Step 2: Run the test and verify RED**

Run: `pnpm exec vitest run electron/db/providerMigration.test.ts`

Expected: FAIL because the four columns are absent.

- [ ] **Step 3: Add schema types and the idempotent migration**

Add nullable metadata fields to Drizzle. Implement column checks with `PRAGMA table_info(provider_configs)` and one parameter-free `ALTER TABLE ... ADD COLUMN` per missing column. Call the migration immediately after `INITIAL_MIGRATION_SQL`.

Use this mapping for legacy rows when converting summaries:

```ts
const LEGACY_PRESET: Record<ProviderType, ProviderPreset> = {
  Codex: "codex-cli",
  ClaudeCode: "claude-code-cli",
  ThirdPartyAPI: "custom-responses"
};
```

- [ ] **Step 4: Run migration and existing database tests**

Run: `pnpm exec vitest run electron/db/providerMigration.test.ts electron/db/client.test.ts electron/services/providerConfigService.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add electron/db src/shared/providers/types.ts
git commit -m "feat: migrate provider runtime metadata"
```

---

### Task 2: Encrypted Provider Credential Vault

**Files:**
- Create: `electron/security/providerCredentialVault.ts`
- Create: `electron/security/providerCredentialVault.test.ts`

**Interfaces:**
- Consumes an injected `SafeStoragePort` with async availability, encrypt, and decrypt methods.
- Produces:

```ts
interface ProviderCredentialVault {
  has(providerId: string): boolean;
  save(providerId: string, secret: string): Promise<void>;
  read(providerId: string): Promise<string | null>;
  remove(providerId: string): void;
}
```

- [ ] **Step 1: Write failing vault tests**

Cover save/read, atomic replacement, removal, invalid provider IDs, unavailable encryption, and a decrypt failure that never includes the secret in its error.

- [ ] **Step 2: Run the tests and verify RED**

Run: `pnpm exec vitest run electron/security/providerCredentialVault.test.ts`

Expected: FAIL because `ProviderCredentialVault` does not exist.

- [ ] **Step 3: Implement minimal encrypted persistence**

Store encrypted buffers under `<appData>/credentials/provider-<safe-id>.bin`. Write to a sibling temporary path using `flag: "wx"`, rename atomically, and set file mode `0o600`. Reject save when `await safeStorage.isAsyncEncryptionAvailable()` is false. Never implement plaintext fallback.

- [ ] **Step 4: Run vault and credential audit tests**

Run: `pnpm exec vitest run electron/security/providerCredentialVault.test.ts electron/security/credentialAudit.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add electron/security/providerCredentialVault*
git commit -m "feat: encrypt provider credentials"
```

---

### Task 3: CLI Detection and Bounded Command Runner

**Files:**
- Create: `electron/services/providers/providerCommandRunner.ts`
- Create: `electron/services/providers/providerCommandRunner.test.ts`
- Create: `electron/services/providers/providerDetectionService.ts`
- Create: `electron/services/providers/providerDetectionService.test.ts`

**Interfaces:**
- Produces `runProviderCommand(input: CommandInput): Promise<CommandResult>` with `command`, `args`, `cwd`, `stdin`, `timeoutMs`, `signal`, and a 1 MB output cap.
- Produces `detectCodex(): Promise<CliProviderStatus>` and `detectClaudeCode(): Promise<CliProviderStatus>`.
- `CliProviderStatus.status` is `connected | not_configured | unavailable | error` and contains no credential material.

- [ ] **Step 1: Write failing runner tests**

Use temporary shell fixtures to prove stdin delivery, cancellation, timeout, non-zero exit, and output-cap termination.

- [ ] **Step 2: Verify runner RED**

Run: `pnpm exec vitest run electron/services/providers/providerCommandRunner.test.ts`

Expected: FAIL because the runner is absent.

- [ ] **Step 3: Implement the runner**

Use `spawn` with `stdio: ["pipe", "pipe", "pipe"]`, a minimal inherited environment, SIGTERM followed by SIGKILL after two seconds, and redacted errors limited to the last 4,000 characters.

- [ ] **Step 4: Write detection tests and verify RED**

Inject a fake runner. Assert Codex uses `login status`; Claude uses an auth-status command when available and maps command-not-found to `unavailable`.

- [ ] **Step 5: Implement detection and run GREEN**

Run: `pnpm exec vitest run electron/services/providers/providerCommandRunner.test.ts electron/services/providers/providerDetectionService.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add electron/services/providers/providerCommandRunner* electron/services/providers/providerDetectionService*
git commit -m "feat: detect local agent runtimes"
```

---

### Task 4: Responses Client and Model Detection Contract

**Files:**
- Create: `electron/services/providers/responsesClient.ts`
- Create: `electron/services/providers/responsesClient.test.ts`
- Create: `electron/services/agent/modelDetectionParser.ts`
- Create: `electron/services/agent/modelDetectionParser.test.ts`

**Interfaces:**
- Produces `ResponsesClient.create(input: ResponsesRequest, signal?: AbortSignal): Promise<string>`.
- Produces `parseModelDetections(text: string, transcript: TranscriptSummary): TalkingHeadDetection[]`.
- Produces `mergeModelDetections(local, model): TalkingHeadDetection[]`.

- [ ] **Step 1: Write failing Responses client tests**

Inject `fetch`. Assert URL normalization to `/responses`, Bearer header, `model`, `input`, optional `reasoning.effort`, 60-second cancellation, non-2xx redaction, and extraction from both `output_text` and message content arrays.

- [ ] **Step 2: Verify client RED**

Run: `pnpm exec vitest run electron/services/providers/responsesClient.test.ts`

Expected: FAIL because the client is absent.

- [ ] **Step 3: Implement the minimal Responses client**

Allow HTTPS and local `http://localhost` / `http://127.0.0.1`; reject URL credentials and all other HTTP origins. Do not log request headers or bodies.

- [ ] **Step 4: Write parser tests and verify RED**

Assert fenced JSON extraction, invalid-item dropping, transcript bounds, action/risk enums, factual-number risk upgrade to high, and overlapping local/model merge using the higher risk.

- [ ] **Step 5: Implement parser and run GREEN**

Use Zod for external JSON and existing transcript/action types for output. A fully unparseable response throws `模型未返回有效剪辑建议`.

Run: `pnpm exec vitest run electron/services/providers/responsesClient.test.ts electron/services/agent/modelDetectionParser.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add electron/services/providers/responsesClient* electron/services/agent/modelDetectionParser*
git commit -m "feat: validate responses model detections"
```

---

### Task 5: Real Provider Configuration Service and IPC

**Files:**
- Modify: `electron/services/providerConfigService.ts`
- Modify: `electron/services/providerConfigService.test.ts`
- Modify: `electron/ipc/providerHandlers.ts`
- Modify: `src/shared/ipc/channels.ts`
- Modify: `src/shared/ipc/types.ts`
- Modify: `electron/preload.ts`

**Interfaces:**
- Produces `configure(input: ConfigureProviderInput): Promise<ProviderConfigSummary>`.
- Produces `testConnection(providerId: string): Promise<ProviderConfigSummary>`.
- Produces `clearCredential(providerId: string): Promise<ProviderConfigSummary>`.
- Produces `refreshStatuses(): Promise<ProviderConfigSummary[]>`.
- `ConfigureProviderInput.apiKey` is accepted only by main-process IPC and is never returned.

- [ ] **Step 1: Replace placeholder service expectations with failing behavior tests**

Test CLI live status, Qwen/custom metadata, encrypted Key save, default switching only after successful connection, credential clearing, and redacted connection errors.

- [ ] **Step 2: Verify service RED**

Run: `pnpm exec vitest run electron/services/providerConfigService.test.ts`

Expected: FAIL because configure/test/clear are absent.

- [ ] **Step 3: Implement service behavior**

Inject credential vault, detection service, and a connection tester. Preserve legacy `saveDefaultProvider` only as an internal compatibility wrapper until renderer migration is complete. Status refresh must not call a paid model for CLI Providers.

- [ ] **Step 4: Add IPC schemas and bridge methods**

Add channels `provider:configure`, `provider:test`, `provider:clear-credential`, and `provider:refresh`. Validate model ID (1-120 chars), reasoning (`low|medium|high`), endpoint, preset, and API Key (1-4096 chars) in main.

- [ ] **Step 5: Run service, IPC, preload, and credential tests**

Run: `pnpm exec vitest run electron/services/providerConfigService.test.ts electron/ipc/providerHandlers.test.ts electron/security/credentialAudit.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add electron/services/providerConfigService* electron/ipc/providerHandlers* electron/preload.ts src/shared/ipc src/shared/providers/types.ts
git commit -m "feat: configure provider connections"
```

---

### Task 6: Codex, Claude, and Responses Agent Adapters

**Files:**
- Create: `electron/services/agent/codexProviderAdapter.ts`
- Create: `electron/services/agent/codexProviderAdapter.test.ts`
- Create: `electron/services/agent/claudeCodeProviderAdapter.ts`
- Create: `electron/services/agent/claudeCodeProviderAdapter.test.ts`
- Create: `electron/services/agent/responsesProviderAdapter.ts`
- Create: `electron/services/agent/responsesProviderAdapter.test.ts`
- Modify: `electron/services/agent/providerAdapters.ts`
- Modify: `electron/main.ts`

**Interfaces:**
- All adapters implement existing `AgentProviderAdapter.analyze(input): Promise<TalkingHeadDetection[]>`.
- Adapters receive only redacted Provider metadata plus a credential resolver owned by main.

- [ ] **Step 1: Write failing Codex adapter test**

Assert an isolated temporary cwd, stdin prompt containing all transcript segments, `--ephemeral`, `--sandbox read-only`, `--ignore-rules`, `--output-schema`, cancellation, and parsed detections.

- [ ] **Step 2: Implement Codex adapter and run GREEN**

Run: `pnpm exec vitest run electron/services/agent/codexProviderAdapter.test.ts`

Expected: PASS.

- [ ] **Step 3: Write failing Claude adapter test**

Assert `-p`, JSON output, plan permission mode, one turn, isolated cwd, cancellation, and parsing of the CLI `result` field.

- [ ] **Step 4: Implement Claude adapter and run GREEN**

Run: `pnpm exec vitest run electron/services/agent/claudeCodeProviderAdapter.test.ts`

Expected: PASS.

- [ ] **Step 5: Write and implement Responses adapter test**

Assert credential resolution occurs immediately before request and the Key is absent from adapter errors and returned detections.

Run: `pnpm exec vitest run electron/services/agent/responsesProviderAdapter.test.ts`

Expected: PASS.

- [ ] **Step 6: Wire production adapters and remove placeholder construction**

Replace `createPlaceholderProviderAdapters()` in `electron/main.ts` with explicit Codex, Claude, and Responses adapters. Retain a single `createProviderAdapters` factory for testability.

- [ ] **Step 7: Run all Agent service tests**

Run: `pnpm exec vitest run electron/services/agent`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add electron/services/agent electron/main.ts
git commit -m "feat: connect agent provider adapters"
```

---

### Task 7: Project Cloud Privacy Gate

**Files:**
- Modify: `electron/services/projectService.ts`
- Modify: `electron/services/projectService.test.ts`
- Modify: `electron/services/agent/agentRunService.ts`
- Modify: `electron/services/agent/agentRunService.test.ts`
- Modify: `electron/services/agent/agentRuntime.ts`
- Modify: `electron/services/agent/agentRuntime.test.ts`
- Modify: `src/features/projects/projectStore.ts`
- Test: `src/features/projects/projectStore.test.ts`

**Interfaces:**
- Agent analysis receives `cloudAiEnabled: boolean` from the current project.
- Renderer produces `setCloudAiEnabled(enabled: boolean): Promise<void>`.

- [ ] **Step 1: Write failing project-default and migration-compatibility tests**

Assert new projects default to cloud off, explicit true persists, and an existing settings JSON with true remains true.

- [ ] **Step 2: Verify project tests RED**

Run: `pnpm exec vitest run electron/services/projectService.test.ts`

Expected: FAIL because the current default is true.

- [ ] **Step 3: Implement the default and store action**

Change only the new-project default; do not rewrite stored project settings.

- [ ] **Step 4: Write failing Agent privacy tests**

With a connected adapter spy, assert cloud false returns local detections and makes zero adapter calls; cloud true calls the adapter. Assert the execution tree says `使用本地规则（云 AI 已关闭）` when off.

- [ ] **Step 5: Implement the main-process gate**

Read the project from `ProjectService` in `AgentRunService` and pass the explicit boolean to `AgentRuntime.analyze`. Do not rely on renderer state.

- [ ] **Step 6: Run privacy and transcription safety tests**

Run: `pnpm exec vitest run electron/services/projectService.test.ts electron/services/agent/agentRunService.test.ts electron/services/agent/agentRuntime.test.ts electron/services/transcription/transcriptionService.safety.test.ts src/features/projects/projectStore.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add electron/services/projectService* electron/services/agent/agentRunService* electron/services/agent/agentRuntime* src/features/projects/projectStore*
git commit -m "feat: enforce project cloud privacy"
```

---

### Task 8: Provider and Privacy Settings UI

**Files:**
- Modify: `src/features/providers/providerStore.ts`
- Modify: `src/features/providers/ProviderSetupPanel.tsx`
- Modify: `src/features/providers/ProviderSetupPanel.test.tsx`
- Modify: `src/features/providers/ProviderStatusCard.tsx`
- Modify: `src/features/workbench/WorkbenchShell.test.tsx`
- Modify: `src/styles/workbench-shell.css`

**Interfaces:**
- Store actions: `configureProvider`, `testProvider`, `clearCredential`, `refreshProviders`.
- UI consumes current project and calls `setCloudAiEnabled`.

- [ ] **Step 1: Write failing renderer tests**

Assert four visible options: Codex, Claude Code, 通义千问, 自定义 Responses. Assert CLI unavailable copy, endpoint/model/key validation, Key never re-rendered, test/default/clear controls, cloud toggle, and exact disclosure that no video/audio is sent.

- [ ] **Step 2: Verify renderer RED**

Run: `pnpm exec vitest run src/features/providers/ProviderSetupPanel.test.tsx src/features/workbench/WorkbenchShell.test.tsx`

Expected: FAIL because the current panel only has three default buttons.

- [ ] **Step 3: Implement store actions and split focused components**

Keep `ProviderSetupPanel.tsx` below 300 lines by extracting `CliProviderCard.tsx`, `ResponsesProviderForm.tsx`, and `CloudPrivacySettings.tsx` when needed. Reuse existing inputs, buttons, status copy, spacing, colors, and 8px-or-less radii.

After renderer migration, remove the old `saveDefault` bridge channel and `saveDefaultProvider` compatibility wrapper; all default changes must go through tested connected Provider records.

- [ ] **Step 4: Add stable layout CSS and run GREEN**

Ensure the 300px side panel uses one-column forms, labels wrap, API Key controls do not overflow, and loading content does not resize the shell.

Run: `pnpm exec vitest run src/features/providers src/features/workbench/WorkbenchShell.test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/providers src/features/projects/projectStore.ts src/styles/workbench-shell.css src/features/workbench/WorkbenchShell.test.tsx
git commit -m "feat: add provider privacy settings"
```

---

### Task 9: Electron Provider and Privacy Closed Loop

**Files:**
- Create: `tests/e2e/provider-privacy.spec.ts`
- Modify: `tests/e2e/vibcut.fixture.ts`
- Modify: `tests/package/verifyPackagedApp.ts`
- Modify: `../DEV-PLAN.md` (workspace status document outside the `vibcut` Git repository)

**Interfaces:**
- Test fixture starts a loopback HTTP Responses server and exposes request count and redacted request records.

- [ ] **Step 1: Write the failing Electron E2E**

Test this single path:

1. Create an isolated project.
2. Open Settings and configure local mock Responses endpoint, model, and test Key.
3. Test connection, set default, and confirm UI says connected without showing the Key.
4. Enable cloud AI and import video + SRT.
5. Confirm mock model detection appears as a real suggestion.
6. Restart the isolated app and confirm Provider/default/credential configured state persists.
7. Disable cloud AI, rerun analysis, and assert mock request count does not increase.
8. Scan isolated SQLite, project files, renderer text, and captured logs for the test Key; expect zero matches.

- [ ] **Step 2: Run E2E and verify RED**

Run: `pnpm exec playwright test tests/e2e/provider-privacy.spec.ts`

Expected: FAIL before the settings/runtime integration is complete.

- [ ] **Step 3: Fix only integration defects exposed by E2E**

Do not weaken assertions or replace production paths with test-only switches. The only test injection is the loopback endpoint and isolated user-data directory.

- [ ] **Step 4: Run targeted and full verification**

Run:

```bash
pnpm test
pnpm typecheck
pnpm eval:suggestions
pnpm audit:credentials
pnpm test:e2e
pnpm package:mac
pnpm package:verify
git diff --check
```

Expected: all commands PASS; package verification sees Provider settings and no renderer/resource errors.

- [ ] **Step 5: Perform visual verification**

Capture Settings at 1440x900 and 2000x1280 plus a collapsed-panel screenshot. Confirm no overflow, overlap, clipped Key controls, one-note palette regression, or workspace-width regression.

- [ ] **Step 6: Fresh two-stage review**

Dispatch a fresh `code-reviewer` from Stage 1 against REQ-008, REQ-009, AC-029 through AC-034, this design, and this plan. Fix every HIGH/MEDIUM finding and restart review from Stage 1; then complete Stage 2.

- [ ] **Step 7: Update plan evidence and commit**

Mark Provider/privacy items Done only after the fresh review passes.

```bash
git add tests src electron
git commit -m "feat: complete provider privacy loop"
```

---

## Plan Self-Review

- Spec coverage: credential storage, CLI detection, Qwen/custom Responses, cloud gate, data disclosure, strict output validation, renderer states, E2E, package verification, and review gates all map to Tasks 1-9.
- Scope: DeepSeek/Kimi Chat Completions, product-owned cloud accounts, media upload, billing, and budgets are explicitly excluded.
- Type consistency: Provider preset names, service methods, store actions, and adapter signatures are defined once and reused by dependent tasks.
- Placeholder scan: no implementation step delegates unspecified error handling or testing; each behavior names its exact test and expected result.
