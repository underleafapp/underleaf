# Agent and PDF pipeline audit — 2026-09-08

This pass traced the implemented V3 agent protocol and V2 document format across request admission, provider streaming, tool execution, checkpoints, recovery, document commits, media preparation, serialization, and the browser WASM worker. It includes fixes and regression tests, not just findings. The repository's AGENTS overview still calls the agent/session system V2; the implementation uses V3.

## Fixed findings

| Area | Failure | Change and evidence |
| --- | --- | --- |
| Agent completion | The agent could complete after an edit without compiling, or after a failed operation in the same batch. | Completion now requires successful verification of the current edited document digest. Failed operations stop remaining calls in their batch. Lifecycle regressions exercise both cases. |
| Compile repair | A prior successful compile could be reused after another edit; attempt numbers always restarted at one. | Checkpoints retain verified digests and attempt counts. Any subsequent edit invalidates verification. The turn permits at most five compilation requests, then surfaces an explicit error rather than resuming indefinitely. |
| Tool resumes | A missing corresponding tool result could silently discard a user answer or compilation result. | A resume without a matching provider-context tool call fails explicitly. |
| Tool envelopes | Duplicate call IDs and nonobject arguments could bypass validation. | Reject both before executing the batch; validate completion summaries and move targets. |
| Change summaries | showChanges compared against the most recent step instead of the original turn input. | Persist the initial content and compare against it across steps and resumes. |
| Context trimming | Large tool results could displace the original user request. | Retain the initiating request and latest user steering along with the latest complete tool/result group. |
| Steering/cancellation | Newly applied steering could still be followed by an obsolete question or completion. Cancellation could race a waiting/completed database transition. | Defer control tools after steering; guard database transitions against cancellation and let the worker settle cancellation. |
| Continuation | Step-limit transitions did not persist the final event sequence. | Persist both continuation envelopes in the durable event cursor. |
| Gemini | Stream opening had no deadline; cancellation could wait for the next chunk. Empty-argument calls could fail. | Bound stream opening and each iterator read, pass the installed SDK's abortSignal, clean up timers, and accept absent arguments as an empty object. |
| SSE backpressure | A client that stopped reading could hold the background worker on an unresolved write. | Bound SSE writes and detach the transport on timeout while durable work continues. Suppress events after the terminal envelope. |
| Request admission | Database exceptions during resume/session loading could leak reservations or leave a queued turn without a worker. | Release reservations on resume errors and compensate failed launch setup. Verify draft/session identity when resuming or reusing a turn. Reject missing checkpoint storage before reserving budget. |
| Recovery state | Consumed question/compile/continuation tokens and previous terminal documents could survive into another phase or turn. | Clear obsolete state; ignore recovery older than streamed events or belonging to another active turn; render stored questions as readable text. |
| Client isolation | Old session requests/recovery could update a newly opened conversation. | Guard asynchronous stream, recovery, compilation, and commit work with conversation generations; check SSE identities and flush the UTF-8 decoder. |
| HTTP errors | Synthesized event ID 1 caused resumed request errors to be discarded behind a nonzero cursor. | Use a local request-error action instead of fabricated SSE. Provide turn reload and PDF verification retry controls. |
| Verification target | Missing staged data could compile the live editor instead, or report success without any compiler callback. | Require a valid staged snapshot and compiler; verify its expected digest; send actual error text and bounded diagnostics with node locations. |
| Unacknowledged results | Completed edits disappeared from session recovery after a reload before acknowledgement. | Keep completed, unacknowledged turns discoverable and block successors until acknowledgement; recognize already-applied content without duplicating editor history or rewinding cloud versions. |
| Snapshot commit | Missing snapshots could be acknowledged and the next queued instruction run despite lost edits. | Do not acknowledge missing/invalid snapshots. Surface a retrieval/application error. Pass the exact final content and variables to compilation. |
| Queue | Two promotions in one React frame could dispatch twice; old queue fetches could replace another conversation's queue; rollback could overwrite concurrent edits. | Use a synchronous promotion guard, reject promotion during document conflicts, isolate queue reads, reset conversation queue state, and reload authoritative state on failed mutations. |
| Worker scheduling | A preview could supersede an export, agent verification, or another equation preview. | Process independent jobs in FIFO order; cancellation removes only the caller's requested work. |
| Worker failure | Frozen synchronous WASM could defeat timers inside the worker; worker errors lost source-map/timing information. | Add a main-realm watchdog that survives caller cancellation, reset a stuck worker, and preserve diagnostic context across the worker boundary. |
| Engine UI | Worker-local Zustand updates never reached the UI's engine status/progress store. | Forward engine state to the main realm. Verified in a real browser. |
| Compilation ownership | Media awaits could mix old/new document revisions; overlapping compiles could clear the busy state or overwrite newer diagnostics. | Copy compilation inputs while preserving immutable binary handles, track outstanding jobs, and publish only the latest request's diagnostics. Track preparation failures as compilation errors too. |
| Media traversal | Media preparation wrote IDs into Plate nodes/text leaves; per-branch concurrency multiplied across nested containers. | Do not mutate editor nodes. Assign optional nested media identities only on the private compilation copy. Preflight and process a flat bounded work list. |
| Media network/cache | Cancellation waited on shared downloads; downloads had no deadline; page dimensions were absent from compression cache keys. | Cancel individual waiters promptly, retain shared fetches for later revisions with a network deadline, and include content width in processed-image keys. |
| Mermaid | Failed HTML-label rasterization fell back to SVG that Typst cannot render correctly. | Return a blocking media diagnostic instead of exporting missing labels. |
| Source maps | With a cover enabled, the cover ID pointed to the body page setup. | Associate source-map IDs with each emitted part directly. |
| Tables | Implicit placement pulled cells from later rows into short rows; huge spans could allocate excessive column arrays. | Emit explicit cell coordinates accounting for rowspans; bound individual spans and warn when limited. Test with actual WASM compilation. |

## Verification

- Baseline: typecheck passed; all 2,921 tests in 250 files passed before this work. Those tests did not cover the new concurrency and recovery failures.
- Focused agent/compiler regression runs passed after updating invalid legacy test fixtures to provide valid SSE identities and staged snapshots.
- Real browser: simultaneous document export, independent export, and equation preview all produced PDFs; the editor input remained unchanged, engine status became ready, and no compiler diagnostics were emitted. The document exercised a cover, inline math, Mermaid, table rowspans, and a short row.
- The browser smoke harness is `scripts/audit/pdf-worker-smoke.html`. Run `bun run dev:frontend`, then open `/scripts/audit/pdf-worker-smoke.html` on that server to repeat it. It uses synthetic content and does not invoke a paid AI provider.
- Final full-suite, dedicated pipeline, and production-build results are recorded below after completion.

## Boundaries

Automated provider tests use mocked SDK responses and database tests use the repository's D1 mocks. Real Typst WASM and the real browser worker were exercised. This pass does not establish production D1/R2 consistency under distributed load, Cloudflare execution lifetime after real client disconnects, paid-provider availability/quality, or rendering correctness for every possible user document. These require staging/production observations and representative failing documents. No production deployment or account changes were performed.

Unrelated edits appeared concurrently in the shared checkout during the audit. They were left intact and are not claimed as part of this change.
