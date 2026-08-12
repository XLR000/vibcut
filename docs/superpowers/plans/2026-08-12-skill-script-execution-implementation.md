# Skill Script Execution Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute an imported Skill's fixed `scripts/analyze.sh` entrypoint exactly once after one-time permission, under a fail-closed macOS sandbox, and feed its validated dynamic context into VibCut's existing Agent analysis pipeline.

**Architecture:** Electron main owns package validation, invocation persistence, path resolution, sandbox profile generation, process execution, cancellation, and output validation. `AgentRunService` remains the workflow coordinator: it pauses at the existing permission state, calls `SkillExecutionService` after approval, combines static and dynamic Skill rules, then invokes the existing `AgentRuntime`.

**Tech Stack:** Electron 42.4.1, Node `child_process`, macOS `/usr/bin/sandbox-exec`, SQLite/Drizzle, Zod 4.4.3, TypeScript 6, Vitest 4.1.9, Playwright Electron 1.62.1.

## Global Constraints

- macOS v1 only; `/usr/bin/sandbox-exec` is mandatory and there is no unsandboxed fallback.
- The only executable entrypoint is `scripts/analyze.sh`; VibCut never guesses an entrypoint or executes every script in `scripts/`.
- Every script invocation requires a fresh user decision scoped to one `SkillInvocation`.
- The process receives the project working copy path, never the original source path.
- The process receives no API keys, tokens, cookies, provider credentials, or inherited application environment.
- `/bin/sh` is launched through `/usr/bin/sandbox-exec` with `shell: false`.
- Timeout is 30,000 ms; stdout and stderr share a 1,048,576-byte limit; `analysisContext` is at most 65,536 UTF-8 bytes.
- Script failure never calls `AgentRuntime`, replaces existing suggestions, mutates the timeline, deletes original media, or overwrites source files.
- Every production behavior starts with a failing test and finishes with targeted and regression verification.

---

## File Map

**Create**

- `electron/services/skills/skillScriptContract.ts`: versioned stdin/stdout contract and strict output parser.
- `electron/services/skills/skillScriptContract.test.ts`: contract serialization and rejection tests.
- `electron/services/skills/skillSandboxProfile.ts`: canonical path validation and sandbox profile construction.
- `electron/services/skills/skillSandboxProfile.test.ts`: profile permission and path-escape tests.
- `electron/services/skills/skillScriptRunner.ts`: bounded, cancellable sandbox process runner.
- `electron/services/skills/skillScriptRunner.test.ts`: real subprocess and sandbox integration tests.
- `electron/services/skills/skillExecutionService.ts`: approved invocation resolution, execution, and result persistence.
- `electron/services/skills/skillExecutionService.test.ts`: context resolution and persistence tests.
- `electron/db/skillInvocationMigration.test.ts`: legacy database migration regression.

**Modify**

- `electron/services/skills/skillPackageParser.ts`, `skillPackageService.test.ts`: fixed-entrypoint validation.
- `src/shared/skills/types.ts`: renderer-safe execution metadata.
- `electron/db/schema.ts`, `migrations.ts`, `client.ts`: persisted script output and error.
- `electron/services/skills/skillPermissionService.ts` and tests: execution-result summary mapping.
- `electron/services/agent/agentRunService.ts` and tests: script execution before Agent analysis.
- `electron/main.ts`: production service wiring.
- `tests/e2e/vibcut.fixture.ts`, `skill-permissions.spec.ts`: real execution and repeated permission.
- `/Users/xlr/vibe cut agent/DEV-PLAN.md`: final completion evidence.

---

### Task 1: Fixed Entrypoint and Versioned Contract

**Files:**
- Create: `electron/services/skills/skillScriptContract.ts`
- Create: `electron/services/skills/skillScriptContract.test.ts`
- Modify: `electron/services/skills/skillPackageParser.ts`
- Modify: `electron/services/skills/skillPackageService.test.ts`

**Interfaces:**
- Produces `SKILL_SCRIPT_ENTRYPOINT`, `SkillScriptInputV1`, `SkillScriptOutputV1`, `serializeSkillScriptInput`, and `parseSkillScriptOutput`.
- `parseSkillSource` rejects a package containing scripts without `scripts/analyze.sh`.

- [ ] **Step 1: Write failing parser and contract tests**

Add these assertions:

```ts
expect(() => parseSkillSource(sourceWithOnlyHelper, "directory"))
  .toThrow("Skill 包缺少脚本入口：scripts/analyze.sh");
expect(parseSkillScriptOutput('{"schemaVersion":1,"analysisContext":"压缩停顿"}'))
  .toEqual({ schemaVersion: 1, analysisContext: "压缩停顿" });
expect(() => parseSkillScriptOutput("not-json")).toThrow("Skill 脚本输出不是有效 JSON");
expect(() => parseSkillScriptOutput('{"schemaVersion":2,"analysisContext":"x"}'))
  .toThrow("Skill 脚本输出协议无效");
```

Add the remaining boundary assertions:

```ts
expect(() => parseSkillScriptOutput('{"schemaVersion":1,"analysisContext":""}'))
  .toThrow("Skill 脚本输出协议无效");
expect(() => parseSkillScriptOutput('{"schemaVersion":1,"analysisContext":"x","extra":true}'))
  .toThrow("Skill 脚本输出协议无效");
expect(() => parseSkillScriptOutput(JSON.stringify({
  schemaVersion: 1,
  analysisContext: "你".repeat(21_846)
}))).toThrow("Skill 脚本输出协议无效");
```

- [ ] **Step 2: Run tests and verify RED**

```bash
pnpm exec vitest run electron/services/skills/skillScriptContract.test.ts electron/services/skills/skillPackageService.test.ts
```

Expected: FAIL because the contract module is absent and arbitrary script names are accepted.

- [ ] **Step 3: Implement the strict contract**

```ts
export const SKILL_SCRIPT_ENTRYPOINT = "scripts/analyze.sh";
export const SKILL_SCRIPT_CONTEXT_MAX_BYTES = 65_536;

export interface SkillScriptInputV1 {
  schemaVersion: 1;
  invocationId: string;
  instruction: string;
  media: { fileName: string; workingCopyPath: string };
  transcript: {
    language: string | null;
    segments: Array<{ startMs: number; endMs: number; text: string }>;
  };
  outputDirectory: string | null;
}

export interface SkillScriptOutputV1 {
  schemaVersion: 1;
  analysisContext: string;
}
```

Use a strict Zod object with `schemaVersion: z.literal(1)` and a trimmed non-empty `analysisContext`. Parse JSON in a dedicated `try/catch`, then enforce `Buffer.byteLength(context, "utf8") <= 65_536`.

- [ ] **Step 4: Enforce the entrypoint**

```ts
if (scripts.length > 0 && !files.has(SKILL_SCRIPT_ENTRYPOINT)) {
  throw new Error(`Skill 包缺少脚本入口：${SKILL_SCRIPT_ENTRYPOINT}`);
}
```

Rename existing positive fixtures from `scripts/run.sh` to `scripts/analyze.sh`; retain one helper-script fixture to prove helpers remain allowed and disclosed.

- [ ] **Step 5: Run GREEN and commit**

```bash
pnpm exec vitest run electron/services/skills/skillScriptContract.test.ts electron/services/skills/skillPackageService.test.ts electron/services/skills/skillPermissionService.test.ts electron/services/agent/agentRunService.test.ts
git add electron/services/skills
git commit -m "feat: define skill script contract"
```

Expected: all targeted tests PASS.

---

### Task 2: Fail-Closed Sandbox and Process Runner

**Files:**
- Create: `electron/services/skills/skillSandboxProfile.ts`
- Create: `electron/services/skills/skillSandboxProfile.test.ts`
- Create: `electron/services/skills/skillScriptRunner.ts`
- Create: `electron/services/skills/skillScriptRunner.test.ts`

**Interfaces:**

```ts
export interface SkillSandboxProfileInput {
  skillRoot: string;
  scriptPath: string;
  workingCopyPath: string;
  outputDirectory: string | null;
  allowNetwork: boolean;
}

export interface RunSkillScriptInput extends SkillSandboxProfileInput {
  stdin: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type SkillScriptRunner = (
  input: RunSkillScriptInput
) => Promise<{ stdout: string; stderr: string }>;
```

- [ ] **Step 1: Write failing profile tests**

```ts
expect(buildSkillSandboxProfile({ ...paths, outputDirectory: null, allowNetwork: false }))
  .not.toContain("(allow network*");
expect(buildSkillSandboxProfile({ ...paths, outputDirectory: output, allowNetwork: true }))
  .toContain("(allow network*");
expect(() => buildSkillSandboxProfile({ ...paths, scriptPath: outsideScript }))
  .toThrow("Skill 脚本路径越界");
```

Replace the installed entrypoint with a symlink after package validation and assert profile generation rejects it.

- [ ] **Step 2: Verify profile RED**

```bash
pnpm exec vitest run electron/services/skills/skillSandboxProfile.test.ts
```

Expected: FAIL because the profile module is absent.

- [ ] **Step 3: Implement canonical path validation and profile construction**

```ts
function assertInside(root: string, candidate: string, message: string): void {
  const relative = path.relative(root, candidate);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error(message);
}

function profileLiteral(value: string): string {
  return JSON.stringify(value)
    .replaceAll("\\u2028", "\\\\u2028")
    .replaceAll("\\u2029", "\\\\u2029");
}
```

Use `fs.realpathSync`, reject symlinks with `lstatSync`, and generate `(version 1)(deny default)` plus minimum process/system reads, read-only access to canonical Skill root and media copy, optional writes to canonical output directory, and network only when `allowNetwork` is true.

- [ ] **Step 4: Write failing real-runner tests**

```ts
await expect(run({ ...valid, stdin: "{}" })).resolves.toEqual(expect.objectContaining({
  stdout: '{"schemaVersion":1,"analysisContext":"executed"}'
}));
await expect(run({ ...timeoutFixture, timeoutMs: 25 })).rejects.toThrow("执行超时");
await expect(run({ ...overflowFixture })).rejects.toThrow("输出超过 1 MB");
await expect(run({ ...outsideReadFixture })).rejects.toThrow("执行失败");
```

Add these outcome assertions using dedicated fixtures:

```ts
await expect(run({ ...nonzeroFixture })).rejects.toThrow("Skill 脚本执行失败");
await expect(run({ ...missingSandboxFixture })).rejects.toThrow("已阻止执行");
await expect(run({ ...allowedWriteFixture })).resolves.toEqual(expect.any(Object));
expect(fs.readFileSync(path.join(output, "result.txt"), "utf8")).toBe("ok");
await expect(run({ ...outsideWriteFixture })).rejects.toThrow("Skill 脚本执行失败");
await expect(run({ ...networkFixture, allowNetwork: false })).rejects.toThrow("Skill 脚本执行失败");
const controller = new AbortController();
const cancelled = run({ ...longFixture, signal: controller.signal });
controller.abort();
await expect(cancelled).rejects.toThrow("Skill 脚本执行已取消");
```

- [ ] **Step 5: Implement the bounded runner**

```ts
spawn(sandboxExecutable, ["-p", profile, "/bin/sh", canonicalScriptPath], {
  cwd: canonicalSkillRoot,
  env: { PATH: "/usr/bin:/bin", HOME: "/var/empty", LANG: "en_US.UTF-8" },
  shell: false,
  stdio: ["pipe", "pipe", "pipe"]
});
```

Count stdout and stderr together, terminate beyond 1,048,576 bytes, default to 30,000 ms, forward abort, and escalate `SIGTERM` to `SIGKILL` after 2,000 ms. Missing `/usr/bin/sandbox-exec` throws `当前 macOS 无法提供 Skill 脚本隔离，已阻止执行`.

- [ ] **Step 6: Run GREEN and commit**

```bash
pnpm exec vitest run electron/services/skills/skillSandboxProfile.test.ts electron/services/skills/skillScriptRunner.test.ts
git add electron/services/skills/skillSandboxProfile* electron/services/skills/skillScriptRunner*
git commit -m "feat: sandbox skill script processes"
```

Expected: profile and real-process tests PASS on macOS.

---

### Task 3: Invocation Persistence and Execution Service

**Files:**
- Create: `electron/db/skillInvocationMigration.test.ts`
- Create: `electron/services/skills/skillExecutionService.ts`
- Create: `electron/services/skills/skillExecutionService.test.ts`
- Modify: `electron/db/schema.ts`
- Modify: `electron/db/migrations.ts`
- Modify: `electron/db/client.ts`
- Modify: `electron/services/skills/skillPermissionService.ts`
- Modify: `electron/services/skills/skillPermissionService.test.ts`
- Modify: `src/shared/skills/types.ts`

**Interfaces:**
- Adds nullable `scriptOutputJson` and `scriptError` to `skill_invocations`.
- Produces `SkillExecutionService.execute(input): Promise<SkillScriptOutputV1>`.

```ts
export interface ExecuteSkillInput {
  runId: string;
  instruction: string;
  transcript: TranscriptSummary;
  signal?: AbortSignal;
}
```

- [ ] **Step 1: Write failing migration test**

Create a legacy `skill_invocations` table without the new columns, open it twice with `createAppDatabase`, and assert:

```ts
expect(columnNames).toEqual(expect.arrayContaining([
  "script_output_json",
  "script_error"
]));
expect(savedInvocation).toEqual({
  id: "legacy-invocation",
  script_output_json: null,
  script_error: null
});
```

- [ ] **Step 2: Verify migration RED**

```bash
pnpm exec vitest run electron/db/skillInvocationMigration.test.ts
```

Expected: FAIL because both columns are absent.

- [ ] **Step 3: Add schema and idempotent migration**

Add to the Drizzle table:

```ts
scriptOutputJson: text("script_output_json"),
scriptError: text("script_error"),
```

Add `migrateSkillInvocationColumns(sqlite)` using `PRAGMA table_info(skill_invocations)` and these statements:

```sql
ALTER TABLE skill_invocations ADD COLUMN script_output_json TEXT;
ALTER TABLE skill_invocations ADD COLUMN script_error TEXT;
```

Call it immediately after `migrateProviderConfigColumns(sqlite)` in `createAppDatabase`.

- [ ] **Step 4: Write failing execution-service tests**

Seed a real project, media working copy, transcript, installed Skill, and approved invocation. Inject a fake runner and assert:

```ts
expect(await service.execute(input)).toEqual({
  schemaVersion: 1,
  analysisContext: "动态规则"
});
expect(run).toHaveBeenCalledWith(expect.objectContaining({
  scriptPath: expect.stringMatching(/scripts\/analyze\.sh$/u),
  workingCopyPath,
  outputDirectory: null,
  allowNetwork: false
}));
expect(database.db.select().from(skillInvocations).get()).toEqual(expect.objectContaining({
  scriptOutputJson: JSON.stringify({ schemaVersion: 1, analysisContext: "动态规则" }),
  scriptError: null
}));
```

Add explicit safety assertions:

```ts
await expect(unapprovedService.execute(input)).rejects.toThrow("尚未获得本次执行授权");
await expect(deletedPackageService.execute(input)).rejects.toThrow("Skill 已卸载或安装文件丢失");
await expect(mismatchedService.execute(input)).rejects.toThrow("Skill 调用上下文不一致");
expect(JSON.parse(run.mock.calls[0][0].stdin)).not.toHaveProperty("sourcePath");
expect(noWriteRun.mock.calls[0][0].outputDirectory).toBeNull();
expect(writeRun.mock.calls[0][0].outputDirectory).toMatch(/analysis\/skill-runs\/invocation-1$/u);
expect(networkRun.mock.calls[0][0].allowNetwork).toBe(true);
await expect(invalidOutputService.execute(input)).rejects.toThrow("输出不是有效 JSON");
expect(database.db.select().from(skillInvocations).get()?.scriptError).toContain("输出不是有效 JSON");
```

- [ ] **Step 5: Implement context resolution and persistence**

The service joins by `runId`, verifies `status === "running"` and `permissionGranted === 1`, resolves canonical package/media/project paths, and creates `analysis/skill-runs/<invocationId>` only with write permission. Execute with:

```ts
const commandResult = await this.runner({
  skillRoot,
  scriptPath: path.join(skillRoot, SKILL_SCRIPT_ENTRYPOINT),
  workingCopyPath,
  outputDirectory,
  allowNetwork: permissions.includes("network") || permissions.includes("external_api"),
  stdin: serializeSkillScriptInput(payload),
  signal: input.signal
});
const result = parseSkillScriptOutput(commandResult.stdout);
```

Persist only validated output. On failure set `scriptError` to a 4,000-character user-safe message, clear `scriptOutputJson`, and rethrow.

- [ ] **Step 6: Extend invocation summaries safely**

Expose only:

```ts
scriptExecuted: boolean;
scriptError: string | null;
```

Map `scriptExecuted` from non-null validated `scriptOutputJson`. Do not expose raw output, absolute paths, stdin, environment, or stderr through IPC.

- [ ] **Step 7: Run GREEN and commit**

```bash
pnpm exec vitest run electron/db/skillInvocationMigration.test.ts electron/services/skills/skillExecutionService.test.ts electron/services/skills/skillPermissionService.test.ts
git add electron/db electron/services/skills/skillExecutionService* electron/services/skills/skillPermissionService* src/shared/skills/types.ts
git commit -m "feat: persist skill script execution"
```

Expected: migration, execution, and permission tests PASS.

---

### Task 4: Agent Workflow Integration and Production Wiring

**Files:**
- Modify: `electron/services/agent/agentRunService.ts`
- Modify: `electron/services/agent/agentRunService.test.ts`
- Modify: `electron/services/agent/agentRunPermissionRecovery.test.ts`
- Modify: `electron/main.ts`

**Interfaces:**
- Adds `skillExecution?: Pick<SkillExecutionService, "execute">` to `AgentRunServiceOptions`; an approved script invocation throws when this dependency is absent instead of silently skipping execution.
- A script Skill completes the Skill step only after real execution succeeds.
- Static `SKILL.md` and dynamic `analysisContext` are combined exactly once.

- [ ] **Step 1: Write failing orchestration tests**

```ts
expect(executeSkill).not.toHaveBeenCalled();
service.decidePermission({ projectId: "project-1", invocationId, allow: true });
await vi.waitFor(() => expect(analyze).toHaveBeenCalledTimes(1));
expect(executeSkill).toHaveBeenCalledTimes(1);
expect(analyze).toHaveBeenCalledWith(expect.objectContaining({
  skillRules: expect.stringContaining("动态脚本规则")
}));
```

Add these orchestration assertions:

```ts
expect(executeSkill).not.toHaveBeenCalled();
expect(analyze).not.toHaveBeenCalled();
expect(afterFailure.suggestions).toEqual(beforeFailure.suggestions);
expect(executeSkill.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
noExecutor.decidePermission({ projectId: "project-1", invocationId, allow: true });
await vi.waitFor(() => expect(noExecutor.getState({
  projectId: "project-1",
  mediaAssetId: "video-1"
}).run?.errorMessage).toBe("Skill 脚本执行服务未连接"));
expect(recovered.run?.status).toBe("failed");
```

- [ ] **Step 2: Verify orchestration RED**

```bash
pnpm exec vitest run electron/services/agent/agentRunService.test.ts electron/services/agent/agentRunPermissionRecovery.test.ts
```

Expected: FAIL because approval currently skips actual script execution.

- [ ] **Step 3: Execute before Agent analysis**

Replace immediate Skill-step completion with:

```ts
const staticSkillRules = this.options.skillPermissions?.getContent(run.id) ?? "";
let scriptOutput: SkillScriptOutputV1 | null = null;
if (invocation?.permissionGranted) {
  if (!this.options.skillExecution) throw new Error("Skill 脚本执行服务未连接");
  scriptOutput = await this.options.skillExecution.execute({
    runId: run.id,
    instruction: run.instruction,
    transcript,
    signal: controller.signal
  });
}
const skillRules = [staticSkillRules, scriptOutput?.analysisContext]
  .filter((value): value is string => Boolean(value))
  .join("\n\n");
this.completeStep(
  run,
  "skill",
  scriptOutput
    ? `${skillStepMessage(invocation?.triggerType, run.skillName)}，脚本已执行`
    : skillStepMessage(invocation?.triggerType, run.skillName)
);
```

Pass `skillRules` once to `AgentRuntime.analyze`. Keep execution inside the existing `try/catch/finally` so status, cancellation, and cleanup remain atomic.

- [ ] **Step 4: Wire the production service**

```ts
const skillExecutionService = new SkillExecutionService({
  database,
  projectService,
  runner: createSkillScriptRunner()
});
const runtime = new AgentRuntime(createProviderAdapters({
  resolveCredential: (providerId) => providerCredentialVault.read(providerId)
}));

const agentRunService = new AgentRunService({
  database,
  projectService,
  transcriptService,
  suggestionService,
  providerConfigService,
  runtime,
  skillSelector: new SkillSelector(skillPackageService),
  skillPermissions: skillPermissionService,
  skillExecution: skillExecutionService
});
```

No renderer IPC is added; existing permission decisions and Agent state updates remain the sole control path.

- [ ] **Step 5: Run Agent regressions and commit**

```bash
pnpm exec vitest run electron/services/agent electron/services/skills
git add electron/main.ts electron/services/agent
git commit -m "feat: execute approved skill scripts"
```

Expected: all Agent and Skill tests PASS.

---

### Task 5: Electron Closed Loop and Release Gates

**Files:**
- Modify: `tests/e2e/vibcut.fixture.ts`
- Modify: `tests/e2e/skill-permissions.spec.ts`
- Modify: `/Users/xlr/vibe cut agent/DEV-PLAN.md`

**Interfaces:**
- The fixture emits valid protocol JSON from a real `scripts/analyze.sh`.
- The test reads isolated SQLite only to prove `script_output_json` persistence; visible state remains asserted through the renderer.

- [ ] **Step 1: Write the failing positive E2E**

Use this script fixture:

```sh
#!/bin/sh
read -r payload
test -n "$payload" || exit 9
printf '%s' '{"schemaVersion":1,"analysisContext":"E2E_SCRIPT_EXECUTED"}'
```

Click `允许本次`, wait for execution-tree text containing `脚本已执行`, and query `<userDataDir>/vibcut.sqlite`:

```ts
expect(database.prepare(
  "SELECT script_output_json FROM skill_invocations ORDER BY created_at DESC LIMIT 1"
).get()).toEqual({
  script_output_json: '{"schemaVersion":1,"analysisContext":"E2E_SCRIPT_EXECUTED"}'
});
```

Start a second run with the same Skill and assert the permission region appears again before a second result is persisted.

- [ ] **Step 2: Run E2E and verify RED**

```bash
pnpm exec playwright test tests/e2e/skill-permissions.spec.ts
```

Expected: FAIL because the current app never executes or persists script output.

- [ ] **Step 3: Complete the E2E fixture and run GREEN**

Remove the old external marker path, keep all artifacts inside the isolated fixture root, close the read-only SQLite handle after assertions, then run:

```bash
pnpm exec playwright test tests/e2e/skill-permissions.spec.ts
```

Expected: PASS for rejection, first approval, actual execution, persisted output, and second-run authorization.

- [ ] **Step 4: Run complete verification**

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
pnpm audit:credentials
pnpm eval:suggestions
git diff --check
```

Expected: every command exits 0, with no credential finding, evaluation regression, or whitespace error.

- [ ] **Step 5: Record evidence and commit**

Update Phase 9 and the status table in `/Users/xlr/vibe cut agent/DEV-PLAN.md` with exact test counts and E2E evidence. Commit repository-owned test changes:

```bash
git add tests/e2e
git commit -m "test: verify skill script execution loop"
```

- [ ] **Step 6: Run mandatory review/fix loop**

Spawn the configured `code-reviewer` in a fresh context with Product Spec AC-038 through AC-042, the approved design, this plan, and the complete diff. Fix every Stage 1 behavioral gap and every Stage 2 safety/quality finding, then rerun Task 5 Step 4 from the beginning. Completion requires a fresh PASS and a fully green verification run.

---

## Completion Evidence

- A real imported `scripts/analyze.sh` remains unexecuted before permission.
- Rejecting permission spawns no process and cancels the run.
- Allowing permission executes exactly once in `/usr/bin/sandbox-exec`.
- Valid dynamic context reaches `AgentRuntime` and persists without renderer leakage.
- A second Agent run requests permission again.
- Sandbox denial blocks undisclosed files and network when not granted.
- Timeout, cancellation, output overflow, non-zero exit, malformed JSON, and missing sandbox fail closed.
- Existing suggestions, timeline state, working media, and original media remain unchanged on failure.
- Full unit, build, Electron E2E, credential audit, suggestion evaluation, and code review gates pass.
