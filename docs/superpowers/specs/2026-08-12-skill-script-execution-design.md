# Skill Script Execution Design

## Goal

Close the remaining positive execution gap for imported Skill packages. After a user grants one-time permission, VibCut executes a single, explicit script entrypoint in a constrained macOS process, validates its output, and passes the resulting analysis context into the existing Agent Runtime.

## Scope

- macOS v1 only.
- Imported Skills with `scripts/analyze.sh`.
- One execution per `SkillInvocation` and one permission decision per execution.
- Dynamic analysis context returned to the existing suggestion pipeline.
- No general workflow engine, multi-script sequencing, interactive terminal, background process, package manager, or persistent daemon.

## Package Contract

An imported Skill that contains any file below `scripts/` must contain `scripts/analyze.sh`. VibCut does not infer an entrypoint or execute every script in the directory. Other files under `scripts/` are helpers that the entrypoint may read or invoke inside the same sandbox and must remain visible in the permission disclosure.

The entrypoint is invoked as:

```text
/usr/bin/sandbox-exec ... /bin/sh <absolute-skill-path>/scripts/analyze.sh
```

VibCut never interpolates script content into a shell command and never uses `shell: true`.

## Input Protocol

VibCut writes one UTF-8 JSON document to stdin:

```json
{
  "schemaVersion": 1,
  "invocationId": "invocation-id",
  "instruction": "整理成节奏紧凑、能直接发布的视频",
  "media": {
    "fileName": "speech.mp4",
    "workingCopyPath": "/.../projects/project-id/media/speech.mp4"
  },
  "transcript": {
    "language": "zh",
    "segments": [
      { "startMs": 0, "endMs": 800, "text": "今天我们来聊剪辑" }
    ]
  },
  "outputDirectory": null
}
```

`workingCopyPath` is the imported project copy, never the original source path. `outputDirectory` is `null` without `write_project_files`; when write access is granted it points to `analysis/skill-runs/<invocationId>/`. The payload contains no project root, original source path, provider secret, API key, token, cookie, or inherited process environment.

## Output Protocol

The script must exit with code 0 and write exactly one UTF-8 JSON document to stdout:

```json
{
  "schemaVersion": 1,
  "analysisContext": "优先删除超过 500ms 的无语义停顿，保留观点之间的呼吸间隔。"
}
```

`analysisContext` must be a non-empty string no longer than 64 KiB. VibCut appends it to the installed `SKILL.md` rules before invoking `AgentRuntime.analyze`. Stderr is diagnostic output only and is never treated as a successful result.

## Components

### `skillScriptContract.ts`

Owns the versioned input/output types and strict Zod output validation. It serializes the minimal invocation payload and rejects unknown schema versions, malformed JSON, empty context, and oversized context.

### `skillSandboxProfile.ts`

Builds a macOS sandbox profile from already-approved permissions. The default profile denies access, then permits the minimum system reads/process operations required by `/bin/sh`, read-only access to the installed Skill package and working media copy, optional write access to the invocation output directory, and network access only when `network` or `external_api` was disclosed and granted.

Paths are canonicalized with `realpath` before profile construction and escaped as profile string literals. The service rejects symlinks, paths outside the installed package/project workspace, and unavailable `/usr/bin/sandbox-exec`. There is no unsandboxed fallback.

### `skillScriptRunner.ts`

Starts `/usr/bin/sandbox-exec` with `shell: false`, a minimal environment (`PATH`, `HOME=/var/empty`, and locale), piped stdin/stdout/stderr, a 30-second timeout, and a 1 MiB aggregate output limit. It forwards Agent cancellation, sends `SIGTERM`, escalates to `SIGKILL` after two seconds, and maps process failures to stable Chinese error messages. The process gets no general writable temporary directory; a persistent invocation output directory is exposed only when `write_project_files` was approved.

### `skillExecutionService.ts`

Loads the approved invocation, installed package, current media working copy, transcript, and project workspace from the database/services. It verifies the invocation is still authorized, creates the optional output directory, calls the runner, validates the result, and persists a bounded result summary or failure reason on `skill_invocations`.

### `agentRunService.ts`

After permission approval and before the analysis step, the service executes the selected script. On success it completes the Skill step with an execution message and combines `SKILL.md` with `analysisContext`. On failure or cancellation it uses the existing run finalization path and does not call `AgentRuntime`, replace suggestions, or mutate the timeline.

## Data Flow

1. Agent selects an imported script Skill and creates a `SkillInvocation`.
2. Existing permission UI displays concrete file, shell, network, and external API capabilities.
3. Denial cancels the run without spawning a process.
4. Approval queues the Agent run exactly once.
5. `SkillExecutionService` resolves canonical approved paths and builds the input payload.
6. `SkillScriptRunner` starts the sandboxed entrypoint and enforces cancellation, timeout, and output limits.
7. The output contract validates stdout and stores a bounded summary.
8. `AgentRunService` appends the dynamic context to Skill rules and invokes the existing runtime.
9. Suggestions continue through the current persistence and review flow.

## Persistence

Add nullable `script_output_json` and `script_error` columns to `skill_invocations`. Successful output stores the validated protocol result. Failure stores only a bounded, user-safe reason. Permission state remains authoritative; script output never turns a denied or blocked invocation into a runnable invocation.

## Failure Behavior

- Missing `scripts/analyze.sh`: reject Skill import with a concrete package error.
- Sandbox unavailable: fail closed and do not spawn `/bin/sh` directly.
- Path escapes or symlink replacement after import: fail before execution.
- Permission denial: preserve the current cancelled behavior.
- Timeout, cancellation, output limit, non-zero exit, invalid UTF-8, invalid JSON, or invalid schema: terminate the script, fail the run, and skip Agent Runtime.
- Network access without a granted network/external API permission: the sandbox denies it.
- Read/write outside the disclosed paths: the sandbox denies it.
- Any execution failure leaves existing suggestions and original media unchanged.

## Testing

- Contract unit tests cover valid output and every schema/size rejection.
- Sandbox profile tests cover canonical path escaping and permission-dependent rules.
- Runner integration tests execute real temporary shell scripts for success, invalid JSON, non-zero exit, timeout, cancellation, output overflow, blocked external file access, and allowed invocation-directory writes.
- Agent service tests prove approval executes once, dynamic context reaches `AgentRuntime`, denial executes zero times, and script failure preserves suggestions.
- Parser tests reject script packages without `scripts/analyze.sh` while allowing helper scripts.
- Electron E2E imports a real script Skill, proves no execution before approval, approves once, observes a successful Skill execution step, and verifies a second run asks again.

## Acceptance Boundary

This phase is complete only when the positive Electron path executes a real `scripts/analyze.sh` after one-time approval and all negative safety paths remain blocked. A permission UI that merely resumes the normal built-in analysis does not count as script execution.
