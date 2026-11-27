# Document saving remediation — 2 October 2026

All 60 findings in [the saving audit](document-saving-audit.md) have implementation changes. Regression tests assert the corrected behavior; the original diagnostic tests asserted the failures. Review also corrected late acknowledgement version handling, native conflict recovery paths, external writer detection after sidebar refresh and conflict inspection, stale replica acknowledgement, stale lock recovery, and upload replacement keys.

## Deployment prerequisite

Apply `migrations/047_document_commit_integrity.sql` to the drafts D1 database **before deploying the API changes**. It creates permanent deletion tombstones and an immutable commit manifest, backfills currently indexed V2 pointers including the older `draft.json` layout, and upgrades history timestamps to milliseconds. `schema.sql` includes the new tables for fresh databases. No production database or service was modified in this task.

Recovery now requires recorded commit evidence. Unproven R2 objects remain quarantined rather than being promoted based on upload time. Cleanup retains committed version objects as recovery evidence; this intentionally trades storage retention for recoverability. Existing copies already containing source-owned URLs need to be duplicated/imported again before their source is deleted; missing historical asset bytes cannot be reconstructed by code.

Embedded images and copied assets count toward the shared 19 MiB document budget. A copy/import exceeding that budget fails before acknowledgement, preserving the source and live editor content.

## Finding-to-change review

| Finding | Corrected behavior | Regression evidence |
| --- | --- | --- |
| B01 | Switch flush completes before the live Plate owner is unmounted. A failed switch retains its editor value. | Hooks H09 |
| B02 | Router departure/draft changes await the active save barrier; failed saves block navigation. | Route departure test, H09 |
| B03 | Native IPC cannot use Fetch keepalive. Dirty native close attempts prevent unload while saving. | Native unload hook test |
| B04 | Network status 0, 408, 429 and server failures remain retryable. | H01, transport timeout tests |
| B05 | A retry retains its detached document, timestamps, CAS version and mutation ID. | H02, SQL mutation replay |
| B06 | Equivalent newer committed conflicts adopt the remote receipt without a second mutation request; an equivalent stale replica cannot acknowledge saving. | Save-attempt and autosave tests |
| B07 | Draft requests have 10-second deadlines including body decoding; owner barriers have a 35-second total deadline. | Hung fetch/body/owner barrier tests |
| B08 | Manual Save intent survives an in-flight autosave and creates its acknowledged checkpoint. | H03 |
| B09 | Persistence schedules existing dirtiness, including failed first creation. | H04 |
| B10 | Initial creation promise and identity survive StrictMode effect replay and receive acknowledgement. | H08 and undefined-ID StrictMode test |
| B11 | Discard completion reschedules later edits and retains a late acknowledged CAS advance. | H07 |
| B12 | Barrier success is bound to its owning document identity. | H06 |
| B13 | Opaque node/publishing data is validated as JSON and deeply detached before queued writes. | R01, opaque JSON tests |
| B14 | Missing existing documents display a read error; creation is explicit. | H05, route missing-document test |
| B15 | Cloud drafts share the client's 10,000-node document envelope. Agent tool limits remain independent. | SQL 501-block save |
| B16 | Draft blocks use the shared 19 MiB document budget instead of a separate 256 KB cap. | SQL large-block save |
| B17 | Aggregate UTF-8 size is checked at both persistence boundaries. Invalid/oversized captures fail without discarding live content. | SQL aggregate overflow, invalid live capture |
| B18 | Snapshot request/data budgets cover savable documents. | SQL 2.2 MB snapshot |
| B19 | Server and cloud adapter reject mismatched object identity. | SQL identity mismatch, R02 |
| B20 | Corrupt V2 content/JSON is distinguished from unsupported legacy format. | V2 handler and SQL corruption tests |
| B21 | Cloud listing errors propagate for normal query error/retry handling. | R09 |
| B22 | Draft listing consumes every cursor page, retaining filters and rejecting repeated cursors. | 101-draft and repeated-cursor tests |
| B23 | Final save CAS requires the draft to remain active. | SQL trash during upload |
| B24 | D1 deletion/tombstoning commits before any object bytes are purged; failed purges resume from tombstones. | SQL failed deletion and purge retry |
| B25 | Tombstones and final CAS prevent an in-flight document upload from committing after deletion. | SQL deletion during upload |
| B26 | Missing-row update preconditions fail; permanent tombstones prevent ID reuse. | SQL stale missing-row update and deleted-ID tests |
| B27 | Pointer CAS, immutable retry receipt, and object commit evidence commit in one D1 batch. | SQL receipt transaction and mutation race |
| B28 | Snapshot IDs are immutable; identical canonical replays succeed and changed content/provenance conflicts. | SQL immutable snapshot and existing concurrency tests |
| B29 | New cloud history uses millisecond timestamps; reads handle both units during rollout. | SQL same-second history |
| B30 | Only ENOENT means empty native history. Corrupt/unreadable sidecars cannot be silently overwritten. | R04 and native history tests |
| B31 | Automatic history throttle advances after acknowledgement. | R05 |
| B32 | Sidecar writes use filesystem coordination and raw-content CAS with bounded merge retries. | R07 and real filesystem CAS test |
| B33 | Snapshot deduplication uses canonical structural content rather than only a 32-bit digest. | Collision fixture and hook checkpoint test |
| B34 | Remote replacement clears undo/redo and replaces persisted metadata as a clean hydration. | Real Plate remote-reload test |
| B35 | Native delete joins the path save queue and rejects later saves to the deleted owner. | R08 |
| B36 | Native replacements compare the owner's observed raw contents under a filesystem lock. Sidebar listing and conflict inspection cannot refresh that fingerprint; explicit overwrite compares the chosen remote bytes. | External writer after listing/inspection, real filesystem CAS |
| B37 | New file paths are claimed exclusively and allocation is serialized; collisions retry with a new filename. | R06 and real exclusive-create test |
| B38 | Directory errors reach allocation, and exclusive create prevents overwriting a pre-existing path. | N05 and real exclusive-create test |
| B39 | Move rewrites every sidecar snapshot's path ownership. | N01 |
| B40 | Move/delete use a case-insensitive extension policy for sidecar paths. | N02 |
| B41 | Move stages primary and history before removing sources, rolls back failed staging, and restores the source when history unlink fails. | N03 and unlink rollback test |
| B42 | Permanent native deletion removes owned history. | N04 |
| B43 | Native replacements sync the completed file and parent directory before acknowledgement; exclusive creation also syncs both. | Atomic sync ordering and real filesystem test |
| B44 | Standalone image imports embed durable bytes before their first document write. | I04 |
| B45 | Native image import/editor/asset-service paths embed bytes without requiring a cloud draft. | I05 and native editor upload test |
| B46 | Reviewed imports materialize before their single commit; persistence rejects transient File/blob state. | I03, R10 |
| B47 | Failed reviewed import creation performs no destructive delete compensation. | I01, Home/sidebar import failure tests |
| B48 | Reviewed import returns its final and only acknowledged save receipt. | I02 |
| B49 | Duplicate/fork/native-format imports detach and embed source-owned upload bytes. | M02, I06, conflict fork tests |
| B50 | Existing upload keys verify byte-identical replay; changed bodies conflict. Editor replacements allocate new valid UUID keys. | Upload immutability/replay/race and hook key tests |
| B51 | Active duplication flushes then captures its live owner, avoiding stale replica reads. Failed flush aborts duplication. | M01 |
| B52 | Shared persistence integrity checks enforce table/row/cell and column-group grammar. | R13 |
| B53 | Shared persistence validation rejects text/element hybrids. | R14 |
| B54 | Media URL/caption types are validated; captions and opaque data reject lossy JSON values. | R15 and malformed-caption tests |
| B55 | Empty-paragraph equivalence ignores generated identity only, retaining semantic style/layout. | R11 and existing semantics tests |
| B56 | Migration operations own unique target keys; uncertain cleanup checks both current pointer and commit evidence. | Concurrent SQL migration, migration CAS tests |
| B57 | Cleanup rechecks each candidate's pointer/commit references and retains acknowledged recovery objects. | SQL pointer-change cleanup and lost-acknowledgement test |
| B58 | Reindex writes canonical migrated bytes to a new immutable object before indexing it. | SQL canonical reindex |
| B59 | Reindex accepts only the latest recorded committed object, excluding tombstones and orphan uploads. | SQL orphan reindex |
| B60 | Reindex advances the proven CAS version rather than resetting it to 1. | SQL recovered version 11 / stale version 1 rejection |

## Committed regression files

- `src/editor/document/saving-integrity.test.tsx`: real hooks, lifecycle, request identity and history deduplication.
- `src/editor/document/repository-integrity.test.ts`: queued capture, schemas, native sidecars, creation/deletion and external writers.
- `src/editor/document/duplicate-integrity.test.ts`: active capture and independent assets.
- `src/editor/document/reload-remote-document.test.ts`: real Plate content and metadata undo boundary.
- `src/features/imports/saving-integrity.test.ts`: finalized imports, safe failure behavior and copied assets.
- `functions/api/drafts/saving-integrity.contract.test.ts`: actual SQLite executes D1 SQL transactions and predicates against `schema.sql`; injected R2 ports exercise races/failures. Requires Node with `node:sqlite` (validation used Node 24).
- `electron/saving-integrity.test.ts`: command failures/moves/history and real filesystem CAS/exclusive claims.
- `src/lib/plate/use-upload-file.test.tsx`: immutable upload identities and offline native image bytes.
- Existing transport, router, upload, import, autosave, conflict, migration and atomic-file tests were updated or extended.

## Validation

Validation used an isolated copy of HEAD with only this commit's saving changes, including just the remote-reload hunk from the shared editor page. Unrelated working-tree changes were excluded.

- Typecheck passed for renderer, Electron and Pages Functions.
- Full isolated suite: **3,851 tests in 426 files passed**.
- After the final review changes, the affected document/import/transport/router/cloud/native suites passed **398 tests in 56 files**. The SQL contract suite then passed **19 tests**, including the additional migration test for backfill and replay-safe timestamp conversion against real SQLite.
- Production web build passed in 41 seconds; Electron main/preload builds passed. Vite's existing large-chunk warning remains.
- Test-tier inventory and architecture guards passed without baseline changes; staged whitespace validation passed.
- The optional bundle gate fails on both unchanged HEAD and these changes: editor static closure is **1,187.5 KiB** on HEAD and **1,190.8 KiB** here, against a **701.0 KiB** budget. The increase is about 3.3 KiB; the baseline/budget was preserved.

Actual power failure, production D1/R2 behavior, and packaged Electron UI were not simulated; SQLite contract tests and real filesystem operations cover the relevant local boundaries.
