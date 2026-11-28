# CLI and MCP bug audit

Date: 22 October 2026

Luna at max reasoning implemented the fixes in five scoped assignments. The parent agent reviewed the patches, requested corrections, and ran centralized verification with one Vitest worker.

## Reviewed fixes

| # | Trigger and previous behavior | Corrected behavior |
| --- | --- | --- |
| 1 | Documented boolean arguments such as `--ok false` were rejected as positional arguments. | Boolean options accept separate `true` and `false` values. |
| 2 | Help and parsing failures ignored `--json=true`. | Early output-mode detection recognizes explicit JSON option values. |
| 3 | `--help` after `--`, or in another option's value position, could incorrectly invoke help. | Help detection respects option boundaries. |
| 4 | Relative document and sync targets resolved against the working directory despite `--root`. | Local targets resolve against the configured project root. |
| 5 | A profile-qualified cloud target combined with `--profile` could include the profile in its document ID. | Matching profiles round-trip; conflicting profiles are rejected. |
| 6 | Asset and session exports ignored the output root and could write outside it. | Outputs use the shared canonical project-path boundary. |
| 7 | Invalid render timeouts or destinations were discovered after starting a durable job. | Those options are validated before starting work. |
| 8 | Cancelled durable jobs returned a successful CLI exit status. | They return cancellation exit status 8. |
| 9 | AI apply returned a failed nested operation as CLI/MCP success. | CLI exit status and MCP `isError` reflect the operation failure. |
| 10 | `mcp serve` discarded the CLI runner's cancellation signal. | The signal reaches the MCP server. |
| 11 | Creating a new sync target silently ignored existing-document revision flags. | Inapplicable preconditions fail before sync starts. |
| 12 | MCP advertised a zero job-wait timeout that its runtime rejected. | The tool schema matches the runtime's positive timeout requirement. |
| 13 | Cyclic error details escaped the MCP error boundary, and large error details bypassed the response cap. | Errors remain serializable and bounded, preserving their domain code. |
| 14 | Resource path variables remained percent-encoded when sent to services. | Variables are decoded once, with malformed encoding rejected. |
| 15 | Live-bridge failures lost their error classification. | Bridge failures map to actionable domain codes with the bridge code retained. |
| 16 | Concurrent live exports could bypass retention caps or race temporary-directory creation. | Artifact writes and accounting are serialized. |
| 17 | Live export artifacts remained on disk after either bridge implementation shut down. | Both bridges dispose their artifact stores on shutdown and startup failure. |
| 18 | Non-boolean optional browser tool annotations were accepted. | All supported annotation hints are validated as booleans. |
| 19 | Event-triggered shutdown could leave rejected promises unobserved; legacy bridge signal hooks accumulated. | Shutdown observes failures, attempts each cleanup, and removes legacy signal hooks. |
| 20 | Legacy bridge serialization failures produced error JSON without marking the MCP call as an error. | Serialization and domain failures explicitly set `isError`. |
| 21 | A local AI resume validation failure permanently claimed the resume handle. | A newly created claim is released; an older uncertain submission retains its recovery claim. |
| 22 | Reusing a steering operation ID with changed input or a different active turn silently replayed another request. | The accepted response identity and input are checked. |
| 23 | Offline or failed remote grant revocation prevented local logout. | Local credentials are removed and the remote revocation failure is reported. |
| 24 | Image signatures alone allowed truncated uploads to become persisted, unrenderable image nodes. | The isolated image worker verifies decoding before persistence. |
| 25 | Uploads could persist images larger than the later capture path allowed. | Stored source bytes or converted PNG bytes respect the 25 MiB asset limit. |
| 26 | Invalid UTF-8 SVG text surfaced as an internal error. | It returns `INVALID_INPUT`. |
| 27 | Malformed render IDs, pages, or PPI could reach resource capture and DOCX quota reservation. | Runtime request validation precedes those side effects. |
| 28 | Invalid asynchronous import scopes and options could queue work before being rejected. | Scope conflicts and format-specific options are validated before owner lookup and queueing. |
| 29 | Text exports unnecessarily required usable font or Chromium installations. | Capability checks follow the format and actual media requirements. |
| 30 | A file edited during asset capture could push a stale local snapshot to the cloud. | Push rechecks the source digest before mutation and recovers prior committed receipts safely. |

## Review corrections

- Dropped template-field preservation because fetching current fields could change an idempotent retry's payload.
- Required `writeKnown` before accepting a sync recovery receipt as a committed write.
- Preserved pending AI resume claims from earlier uncertain submissions.
- Applied normalized-image size limits to converted bytes that are actually persisted, retaining valid compressed direct-format uploads.
- Corrected canonical-path test assertions for macOS `/var` and `/private/var` aliases.
- Kept the new AI service code within the existing 500-line module limit without changing the architecture baseline.

## Verification

Completed checks:

- `bun run typecheck`: passed across the frontend, Electron, functions, and workspace packages.
- Focused CLI/MCP/runtime Vitest run under the packaged Node 24 runtime, with one worker: **31 files passed, 165 tests passed**. The live relay test was excluded from this focused run; the HTTP sync and multi-format renderer suites were also excluded after their sandbox failures were established.
- Three no-listener legacy bridge tooling tests: passed, covering origin validation, tool annotations, and result/error serialization.
- `node scripts/check-test-tiers.mjs`: passed; 515 files are classified across all six tiers.
- `bun run build:cli` and `bun run build`: passed.
- Built CLI smoke under Node 24: created and edited a native document through relative root paths, exported Markdown and an 8,029-byte native PDF, and connected the official MCP SDK through stdio. The MCP server advertised 72 tools, read and edited the same document, rejected a stale revision with `isError`, and preserved the successful edit on CLI readback.
- `git diff --check`: passed.

Verification limits:

- Real loopback HTTP/WebSocket tests fail with `listen EPERM`, and Chromium fails its macOS Mach-port startup inside this managed sandbox. Existing integration tests remain enabled. The new sync regressions use an in-memory cloud with real files, locks, and journals so those cases also run without a listener.
- A full one-worker Vitest run was attempted. The execution environment disconnected before a completed result was available, so the full suite is not reported as passing.
- The architecture guard still reports the pre-existing `block-draggable.tsx` size exception and the independently modified `block-menu.tsx` module size. No architecture baselines were relaxed; changed CLI/MCP/runtime modules satisfy the size limits, and the guard reports zero import cycles.

The digest preflight catches edits before the cloud request. An external writer that does not cooperate with the local lock can still edit during the request; the preflight is not a transaction spanning the filesystem and the cloud.
