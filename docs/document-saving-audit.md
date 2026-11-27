# Document saving, failure, and corruption audit

Audited on 2 October 2026 against the current working tree. **60 findings**, covering cloud drafts, native files, autosave, navigation, conflict recovery, imports, media, snapshots, and operator recovery.

This records the pre-fix findings. Remediation and current regression coverage are documented in [document-saving-fixes.md](document-saving-fixes.md). Existing unrelated uncommitted work was preserved. Related symptoms are grouped where they share a cause. P1 means a path to lost edits, destructive recovery, corruption, or failure of a normal save/import; P2 means a narrower reliability or recovery defect. Some P1 failures need concurrent writers or an injected storage failure, as described below.

**Evidence:** 53 audit tests passed in six files. These tests assert the current broken behavior, so a passing audit test confirms the finding; it does not mean the bug is fixed. React tests exercise real hook implementations, repository tests exercise real adapters with injected ports, and server tests exercise real handlers with controlled D1/R2 doubles. `Trace` means a source-established failure sequence without a dedicated executable reproduction. No production service was called, and actual power loss was not simulated.

Validation: `bun run typecheck` passed; the existing `bun run test:run` passed **3,833 tests in 422 files**. Production build result is recorded at the end of this report.

The original diagnostic files below are local audit evidence outside standard discovery. Committed tests asserting the corrected behavior are linked in the remediation report. Source line references describe the audited tree before remediation.

Original audit test IDs resolve to these files:

| Prefix | Evidence file |
| --- | --- |
| H | [Hooks and editor lifecycle](/Users/ayush/Developer/talex/tmp/document-saving-audit-20261002/hooks.test.tsx) |
| R | [Repositories and validation](/Users/ayush/Developer/talex/tmp/document-saving-audit-20261002/repositories.test.ts) |
| S | [Cloud handlers and recovery](/Users/ayush/Developer/talex/tmp/document-saving-audit-20261002/server.test.ts) |
| N | [Native file commands](/Users/ayush/Developer/talex/tmp/document-saving-audit-20261002/native.test.ts) |
| I | [Imports](/Users/ayush/Developer/talex/tmp/document-saving-audit-20261002/imports.test.ts) |
| M | [Duplicate mutations](/Users/ayush/Developer/talex/tmp/document-saving-audit-20261002/mutations.test.ts) |

## Autosave and document lifecycle

### B01 — [P1] A rejected document switch loses the live editor value

[Source: loader](/Users/ayush/Developer/talex/src/editor/document/use-document-loader.ts:166). Evidence: **H09**.

Edit A, make its save fail, then select B. The loader sets `isLoaded=false` before awaiting A's flush, unmounting A's editor. Restoring A's route reuses `initialContentRef`, which still contains the originally loaded value. The reproduction remounts the editor with `original` and loses `UNSAVED`, despite the store remaining dirty. Keep the live editor mounted until the switch barrier succeeds, or preserve its detached value through the failed handoff.

### B02 — [P1] Navigation away from the editor abandons failed saves and their content

[Source: unmount flush](/Users/ayush/Developer/talex/src/editor/document/use-document-page-lifecycle.ts:59), [Home link](/Users/ayush/Developer/talex/src/components/document-editor-header.tsx:72). Evidence: **Trace**.

Edit a draft, disconnect or reject its save, and click Home. This navigation has no save barrier; cleanup fires a promise and discards the Plate owner. The metadata store cannot reconstruct its children. Returning creates a fresh initial-content ref, reloads the older server value, and marks hydration saved. Add a route departure barrier and a recovery copy of dirty content.

### B03 — [P1] Small native documents bypass unload protection even though IPC has no keepalive

[Source: unload decision](/Users/ayush/Developer/talex/src/editor/document/use-document-page-lifecycle.ts:35), [size test](/Users/ayush/Developer/talex/src/editor/document/use-document-persistence.ts:162). Evidence: **Trace**.

A small dirty native document passes the JSON keepalive size test, so `beforeunload` does not prevent closing when no save is already running. Its flush uses asynchronous Electron IPC and filesystem writes, not Fetch keepalive. Closing the renderer/application can terminate that work before acknowledgement. Use repository-specific unload capabilities and defer native close until the file save settles.

### B04 — [P1] Normalized network errors stop autosave retries

[Source](/Users/ayush/Developer/talex/src/editor/document/use-document-persistence.ts:74). Evidence: **H01**.

The transport wraps a dropped connection in `ApiError(status=0)`; the repository carries that into `DocumentStorageError`. `failureKind` treats every status below 500 except 429 as fatal, including 0 and 408. The reproduction waits 30 seconds and sees only the original save. Honor transport retryability and classify status 0/408 as retryable.

### B05 — [P1] Autosave retries reuse an idempotency key with a different request hash

[Source: document capture](/Users/ayush/Developer/talex/src/editor/document/use-document-persistence.ts:145), [receipt comparison](/Users/ayush/Developer/talex/functions/api/drafts/[id].ts:66). Evidence: **H02, S01**.

Lose all responses after a save commits, then retry the unchanged revision. The hook retains `mutationId` but rebuilds `updatedAt`. The server hashes the whole request and rejects the changed body as `IDEMPOTENCY_KEY_REUSE`. A successfully stored document can become a persistent false conflict. Retain the entire serialized request for retries of one mutation.

### B06 — [P1] Equivalent-conflict recovery changes CAS version without changing its mutation ID

[Source](/Users/ayush/Developer/talex/src/editor/document/document-save-attempt.ts:143). Evidence: **S02** and the recovery call's options.

When the remote document equals local content, recovery resends the same mutation with a new `clientVersion`. That field participates in the receipt hash. If the original receipt exists, this second request is rejected even when every document field is identical. Adopt an equivalent committed remote result, or allocate a new mutation for a new compare-and-swap attempt.

### B07 — [P1] A hung request can lock saving and the save barrier indefinitely

[Source: fetch](/Users/ayush/Developer/talex/src/lib/api-client.ts:104), [barrier](/Users/ayush/Developer/talex/src/editor/document/use-document-persistence.ts:414). Evidence: **Trace**.

Let a save request remain connected without completing. Draft requests have no application timeout. `inFlightRef` blocks subsequent writes, while `saveBarrier` awaits `saveNow` before reaching its bounded polling loop. Its 60 iterations therefore do not bound the hung save. Add request deadlines and an overall barrier deadline that can cancel the request.

### B08 — [P2] Manual Save during autosave silently drops the manual history checkpoint

[Source](/Users/ayush/Developer/talex/src/editor/document/use-document-persistence.ts:189). Evidence: **H03**.

Start autosave, then press Save before it completes. The in-flight branch records scheduling/flush flags but does not retain `manualSnapshot`. The only checkpoint created is `auto_save`. Carry the pending manual checkpoint intent through the in-flight transition and resolve it after the acknowledged save.

### B09 — [P1] Failed initial document creation is never scheduled for retry

[Source](/Users/ayush/Developer/talex/src/editor/document/use-document-loader.ts:141). Evidence: **H04**.

Make the first create fail temporarily. The loader opens the editor with dirty metadata and an error. Mounting the persistence hook does not schedule existing dirtiness; no retry timer was created by the loader either. Waiting 60 seconds causes no additional save until an edit/manual/lifecycle event occurs. Route initial creation through the persistence retry owner, or explicitly schedule the failed creation.

### B10 — [P2] StrictMode replay abandons initial creation acknowledgement

[Source](/Users/ayush/Developer/talex/src/editor/document/use-document-loader.ts:157), [StrictMode root](/Users/ayush/Developer/talex/src/main.tsx:110). Evidence: **H08**.

In development, the first effect starts native creation, cleanup aborts its generation, and the replay's cached-content branch marks the document loaded without adopting the pending operation. The first write's completion is then discarded. The reproduction leaves `filePath=null` and status `saving` after the native write returns a path. Retain ownership of initial creation across effect replay and acknowledge its result once.

### B11 — [P1] Discarding during a save can strand all subsequent edits

[Source: discard](/Users/ayush/Developer/talex/src/editor/document/use-document-persistence.ts:369), [completion guard](/Users/ayush/Developer/talex/src/editor/document/use-document-persistence.ts:317). Evidence: **H07**.

Start a save, discard pending changes, edit again, and let both the idle and maximum timers fire before the old request finishes. They see `inFlightRef=true` and return. Discard changed the generation, so the old request's finalizer skips scheduling the remaining dirty work. No timers remain. Cancel/settle the old operation and schedule current dirtiness independently of that operation's generation.

### B12 — [P1] An old persistence owner's barrier can acknowledge a different document

[Source](/Users/ayush/Developer/talex/src/editor/document/use-document-persistence.ts:407). Evidence: **H06**.

Retain A's barrier callback, change the global store to clean B, then call A's barrier. It returns `{success:true, version:B.version}` before checking its bound identity. A consumer waiting on A can proceed against B's acknowledgement. Bind the barrier result to the owner ID/generation and fail when ownership changed.

### B13 — [P1] Queued saves retain mutable references inside node data

[Source](/Users/ayush/Developer/talex/src/editor/document/cloud-document-repository.ts:86), [passthrough schema](/Users/ayush/Developer/talex/src/contracts/document/schema.ts:219). Evidence: **R01**.

Queue a drawing behind an earlier save, then mutate its stroke color. The main node schema clones structural children but preserves opaque passthrough properties; the secondary custom-node parse is only validation. The queued save stores the newer stroke, despite claiming to capture a detached snapshot. Deep-clone all JSON node/publishing data before queuing, and reject nonserializable values.

### B14 — [P1] Opening a missing existing document writes a blank replacement at the same ID

[Source](/Users/ayush/Developer/talex/src/editor/document/use-document-loader.ts:223). Evidence: **H05**.

Open an existing/deleted ID and return 404, including a row whose R2 object is missing. The loader invokes creation with that same ID and blank content, rather than presenting a read failure. This can resurrect a deleted draft or replace a recoverable missing-object state after a conflict overwrite. Separate explicit creation from loading and give new documents fresh IDs.

## Cloud save and deletion boundaries

### B15 — [P1] Editor-valid documents with 501 top-level blocks cannot save

[Source](/Users/ayush/Developer/talex/functions/api/utils/limits.ts:3). Evidence: **S03**.

The client persistence schema allows up to 10,000 tree nodes, but PUT rejects more than 500 top-level nodes. A normal long document validates locally and then receives a permanent 400. Share limits across runtimes and enforce them visibly before the editor creates an unsavable value.

### B16 — [P1] Editor-valid individual blocks exceed the server's save limit

[Source](/Users/ayush/Developer/talex/functions/api/utils/limits.ts:4). Evidence: **S04**.

A paragraph with 256,001 text bytes passes local validation but is rejected by the server's 256,000-byte serialized-node limit; overhead makes the practical text threshold even smaller. Large pasted text/code or embedded images can permanently disable saving the entire draft. Validate serialized node bytes locally and provide a recoverable split/compress path.

### B17 — [P1] Aggregate document size can disable saving despite every node being valid

[Source](/Users/ayush/Developer/talex/functions/api/utils/limits.ts:6). Evidence: **S13**.

Ninety 240-KB paragraphs satisfy the node count, schema, and individual node limit but exceed the 20-MiB body cap. The editor accepts the value and the save returns 413. Add a shared aggregate UTF-8 budget and warn/block the specific operation that crosses it, preserving export/recovery of the current value.

### B18 — [P1] A successfully saved draft can be too large for every recovery snapshot

[Source](/Users/ayush/Developer/talex/functions/api/utils/limits.ts:7), [snapshot limit](/Users/ayush/Developer/talex/functions/api/drafts/[id]/snapshots/index.ts:125). Evidence: **S14**.

Ten 220-KB paragraphs save successfully as a draft but exceed the roughly 2-MiB snapshot request limit. Automatic/manual history writes fail, leaving a valid document without the promised recovery history. Support the same size envelope for snapshots as drafts, or store snapshot bodies in object storage.

### B19 — [P1] Cloud reads can hydrate the wrong document identity

[Source: server read](/Users/ayush/Developer/talex/functions/api/drafts/[id].ts:147), [client read](/Users/ayush/Developer/talex/src/editor/document/cloud-document-repository.ts:18). Evidence: **S08, R02**.

Point A's index at a structurally valid object with `id=B`. Neither boundary verifies payload identity against the requested draft. The loader adopts B and A's version, potentially routing and saving A's content into B. Verify the requested ID, indexed owner, and object document ID together; reject mismatches as corruption.

### B20 — [P2] Current-format corruption is reported as unsupported legacy format

[Source](/Users/ayush/Developer/talex/functions/api/drafts/[id].ts:148). Evidence: **S15**.

Corrupt a V2 object's `content` shape. GET returns 415 `UNSUPPORTED_LEGACY_FORMAT` for every schema failure, and the UI says migration is unsupported/start a new document. This hides a recoverable V2 corruption incident behind an unrelated legacy explanation. Distinguish unsupported versions from invalid/corrupt current documents.

### B21 — [P2] Draft listing failures appear as successful empty accounts

[Source](/Users/ayush/Developer/talex/src/editor/document/cloud-document-repository.ts:128). Evidence: **R09**.

Return a network error, 401, 429, or 500 while listing. The repository catches any `ApiError` and resolves `[]`; React Query receives success and cannot expose/retry the failure normally. Users see their documents disappear. Propagate failures while retaining the last good list.

### B22 — [P1] Documents after the first 100 disappear from listing and search

[Source: cursor returned](/Users/ayush/Developer/talex/functions/api/drafts/index.ts:112), [cursor ignored](/Users/ayush/Developer/talex/src/lib/draft-api-client.ts:144). Evidence: **Trace**.

Create more than 100 active or trashed drafts. The server paginates, but the client has no cursor option or follow-up loop; `listMetas` consumes only the first response. Older documents, favorites, and trash entries become inaccessible through the product's lists/search. Consume all pages or expose pagination to the UI.

### B23 — [P2] A save can commit after the draft is moved to trash

[Source](/Users/ayush/Developer/talex/functions/api/drafts/[id].ts:257). Evidence: **S05**.

PUT reads an active row, another request sets `trashed_at`, and PUT finishes its R2 write. Its final UPDATE predicates only on version/owner/schema; metadata mutations do not change version. The save returns 200 against a trashed draft despite the API's explicit prohibition. Include `trashed_at IS NULL` in the final CAS and classify the losing result correctly.

### B24 — [P1] A failed D1 delete leaves live rows with all document objects deleted

[Source](/Users/ayush/Developer/talex/functions/api/utils/drafts.ts:49). Evidence: **S06**.

Let R2 deletion succeed and the subsequent D1 batch fail. The endpoint reports failure, but its remaining draft row points to missing content; GET now returns 404. The comment's claim that this supports safe retry does not preserve readability. Tombstone transactionally first, then perform resumable cleanup, retaining recovery data until cleanup completes.

### B25 — [P1] Concurrent deletion can erase an acknowledged save

[Source](/Users/ayush/Developer/talex/functions/api/utils/drafts.ts:35), [unconditional index delete](/Users/ayush/Developer/talex/functions/api/utils/drafts.ts:63). Evidence: **Trace**.

Deletion enumerates A's old objects; PUT commits a new pointer and returns 200; deletion then removes A's D1 row without checking its version. The just-acknowledged save becomes inaccessible and its new object can be orphaned. Introduce a deletion state/lease and exclude saves once deletion begins, with a version-checked transition.

### B26 — [P1] A late stale update recreates a permanently deleted draft

[Source](/Users/ayush/Developer/talex/functions/api/drafts/[id].ts:233). Evidence: **S07**.

Delete A, then deliver an old PUT with `clientVersion=99`. With no row, the version check is skipped and INSERT creates version 1. The server cannot distinguish creation from an update to a deleted identity. Reject update preconditions against missing rows and retain deletion tombstones or require an explicit create operation.

### B27 — [P1] Receipt creation is not atomic with the document commit

[Source](/Users/ayush/Developer/talex/functions/api/drafts/[id].ts:297). Evidence: **S16**.

Commit mutation M as version 2, delay its receipt write, then submit changed content under M with `clientVersion=2`. The second request sees no receipt, commits version 3, and inserts its own receipt. Both different bodies receive 200 under one supposedly immutable mutation ID. Reserve/validate mutation identity transactionally with the pointer CAS and verify receipt insert conflicts.

## History and conflict recovery

### B28 — [P1] Existing cloud history entries can be rewritten under the same snapshot ID

[Source](/Users/ayush/Developer/talex/functions/api/drafts/[id]/snapshots/index.ts:162). Evidence: **S09** (SQL contract assertion).

POST snapshot S, then POST S again for the same draft with different content. The upsert replaces `data`, title, type, and provenance rather than verifying an immutable replay. Recovery history silently changes in place. Make snapshot IDs immutable and compare a stored content hash on retries.

### B29 — [P2] Cloud snapshots within one second have arbitrary chronology

[Source](/Users/ayush/Developer/talex/functions/api/drafts/[id]/snapshots/index.ts:156). Evidence: **S09** and SQL ordering trace.

Create two manual checkpoints in one second. The server discards the client's millisecond timestamp and stores both `timestamp` and `created_at` in seconds. Ties sort by random UUID, so an older checkpoint can become the default/latest and retention can prune newer content first. Preserve millisecond precision or assign a monotonic per-draft sequence.

### B30 — [P1] Unreadable/corrupt local history is overwritten as though it were empty

[Source](/Users/ayush/Developer/talex/src/editor/document/snapshot-repository.ts:193). Evidence: **R04**.

Make the sidecar read fail with EACCES or invalid JSON, then make a new manual snapshot. `read` catches every failure and returns `[]`; `save` writes a one-entry replacement, erasing recovery data if writing subsequently succeeds. Treat only ENOENT as empty and preserve/quarantine corrupt history before repair.

### B31 — [P2] A failed automatic snapshot consumes its retry throttle

[Source](/Users/ayush/Developer/talex/src/editor/document/snapshot-repository.ts:117). Evidence: **R05**.

Fail an automatic snapshot and immediately retry after a successful document save. `makeSnapshot` already advanced `lastAutoSave`; the retry is dropped for two seconds despite no snapshot being stored. This contradicts failure-safe acknowledgement in the hook. Advance the repository throttle only after persistence succeeds, or clear it on failure.

### B32 — [P1] Concurrent native history writers erase each other's snapshots

[Source](/Users/ayush/Developer/talex/src/editor/document/snapshot-repository.ts:186). Evidence: **R07**.

Two repository instances/processes read the same sidecar and each merge one new snapshot. Their queues are instance-local, and the last write loses the other checkpoint. This is reachable across native app instances; macOS skips the single-instance lock. Serialize in the main process and use a filesystem lock/CAS for external processes.

### B33 — [P2] Digest collisions suppress snapshots of different content

[Source: hash](/Users/ayush/Developer/talex/src/editor/document/persistence-semantics.ts:95), [deduplication](/Users/ayush/Developer/talex/src/editor/document/use-document-snapshots.ts:38). Evidence: **R12**.

For the tested document shape, paragraph texts `17iql9e/91991` and `1dv3oez/93698` both produce digest `58246104`. An auto checkpoint of the second content is skipped after the first. A 32-bit hash is insufficient as the sole equality check for recovery history. Use structural equality or a collision-resistant digest before suppressing a write.

### B34 — [P1] Reloading a remote conflict leaves undo history with incompatible metadata

[Source](/Users/ayush/Developer/talex/src/components/document-editor-page.tsx:343). Evidence: **Trace**.

Choose the remote version, then Undo. The reload removes/inserts Plate nodes through normal history recording, but changes title/publishing/variables directly and attaches no metadata undo entry. Undo can restore local text alongside remote metadata; older undo batches also survive a document-wide replacement. Reset history on reload, or record a complete document transaction with matching metadata.

### B35 — [P1] Native deletion races the same repository's pending save

[Source](/Users/ayush/Developer/talex/src/editor/document/electron-file-document-repository.ts:116). Evidence: **R08**.

Start saving A and delete A before its write settles. `deleteMany` bypasses the per-path save queue. The pending atomic replacement can then recreate the file after permanent deletion. Coordinate deletion with the path queue, cancel pending writes, and reject future writes to a deleted generation.

## Native file persistence

### B36 — [P1] Local saves silently overwrite another writer's newer content

[Source](/Users/ayush/Developer/talex/src/editor/document/electron-file-document-repository.ts:68). Evidence: **Trace**.

Open the same file in two app instances, or edit it externally. Each instance can save its old copy without reading a fingerprint or comparing a version; every local save returns version 1. An atomic rename prevents truncation but does not prevent lost updates. Track a content/mtime fingerprint and require a matching expected version before replacement.

### B37 — [P1] New documents can overwrite each other across native repository instances

[Source](/Users/ayush/Developer/talex/src/editor/document/electron-file-document-repository.ts:81). Evidence: **R06**.

Two instances create same-titled documents after seeing the same directory listing. Their creation queues are instance-local and choose the same unused path; the write is overwrite-capable. One document replaces the other. Claim new paths using an exclusive create primitive or a shared filesystem lock.

### B38 — [P1] A directory listing failure can cause new-file creation to overwrite an existing file

[Source](/Users/ayush/Developer/talex/electron/commands/files.ts:65), [allocation](/Users/ayush/Developer/talex/src/editor/document/electron-document-path.ts:70). Evidence: **N05** plus allocation/write trace.

Make listing fail while writing a known child path remains permitted. The IPC layer returns `[]`, so the allocator concludes `Untitled document.underleaf` is unused. Its normal replacement save can overwrite an existing same-titled document. Propagate listing failures and use exclusive creation even after a successful listing.

### B39 — [P1] Moving a native document makes its preserved history disappear

[Source](/Users/ayush/Developer/talex/electron/commands/files.ts:117), [identity filtering](/Users/ayush/Developer/talex/src/editor/document/snapshot-repository.ts:199). Evidence: **N01**.

Move A to B using the native command. The sidecar's JSON is copied verbatim, leaving each snapshot's `draftId` equal to A's old path. Loading B filters every entry out as belonging to a different document. Use immutable document IDs for history ownership or rewrite all sidecar ownership during a transactional move.

### B40 — [P2] Uppercase document extensions lose their sidecars on move

[Source](/Users/ayush/Developer/talex/electron/commands/files.ts:92). Evidence: **N02**.

Move `a.UNDERLEAF`. The repository creates `a.underleaf.versions` case-insensitively, but the command's case-sensitive replacement searches for `a.UNDERLEAF.underleaf.versions`. It moves only the document and leaves history behind. Reuse the shared case-insensitive sidecar path policy.

### B41 — [P1] A sidecar move failure leaves the document half-moved

[Source](/Users/ayush/Developer/talex/electron/commands/files.ts:113). Evidence: **N03**.

Let the primary destination write/unlink succeed and the sidecar destination fail with ENOSPC. The command returns failure after removing the original document, with the primary at the destination and history at the source. A retry no longer finds the original file. Stage both outputs before removing either source, and implement rollback/journal recovery.

### B42 — [P2] Permanent native deletion leaves all historical document contents on disk

[Source](/Users/ayush/Developer/talex/electron/commands/files.ts:136). Evidence: **N04**.

Delete a native draft. Only the primary file is unlinked; its `.underleaf.versions` remains with up to 50 complete historical values. Permanent deletion is incomplete and old sidecars can interfere with later reuse of that path. Delete or deliberately quarantine the owned history as part of the deletion transaction.

### B43 — [P2] Native save acknowledgement does not guarantee crash durability

[Source: filesystem port](/Users/ayush/Developer/talex/electron/main.ts:69), [replacement](/Users/ayush/Developer/talex/electron/atomic-file.ts:24). Evidence: **Trace; actual power failure not simulated**.

The temp file is written and renamed without syncing the file or parent directory. A power/kernel failure after the returned promise can lose the acknowledged contents or directory entry. Atomic replacement guarantees visibility, not durable storage. Flush the replacement file and directory before acknowledging when the product promises durable saves.

## Imports, duplication, and media integrity

### B44 — [P1] Standalone image import uploads before its owning draft exists

[Source](/Users/ayush/Developer/talex/src/features/imports/import-registry.ts:226), [ownership requirement](/Users/ayush/Developer/talex/functions/api/uploads/[key].ts:76). Evidence: **I04**.

Import a PNG from Home/sidebar. The converter uploads with a newly generated draft ID before `importFileWithRegistry` creates that draft. The upload endpoint requires an existing owned row and returns 404, so normal image imports fail. Create a provisional draft first and finalize its image through a recoverable transaction.

### B45 — [P1] Native image workflows depend on a cloud draft that does not exist

[Source: import materialization](/Users/ayush/Developer/talex/src/lib/import-model-to-plate.ts:189), [editor upload](/Users/ayush/Developer/talex/src/lib/plate/use-upload-file.ts:88). Evidence: **I05** and editor upload trace.

Import a PDF/DOCX with an image or insert a local image in a native draft. These workflows still upload `draft-image` assets against the local file's document UUID, but native saves never create a cloud draft row. Uploads fail with 404 (or auth failure offline), and imports can delete the provisional local document. Provide a local asset adapter or embed durable image bytes in native documents.

### B46 — [P1] Two-phase imports commit temporary blob URLs and destroyed File handles

[Source](/Users/ayush/Developer/talex/src/features/imports/import-pipeline.ts:132), [schema acceptance](/Users/ayush/Developer/talex/src/contracts/document/schema.ts:219). Evidence: **I03, R10**.

The first import save stores `blob:...` image URLs plus `File` objects, which serialize to `{}`. If the process closes before materialization/finalization, reopening has neither usable bytes nor a valid URL. The persisted schema accepts this state. Persist a safe placeholder/provisional transaction separately, then commit only durable assets; reject transient handles at the document boundary.

### B47 — [P1] Failed import creation can delete an unrelated existing draft

[Source](/Users/ayush/Developer/talex/src/features/imports/import-pipeline.ts:143). Evidence: **I01**.

Call the commit helper with an existing `draftId` and make its first save fail/conflict. `saved` is still undefined, but catch unconditionally deletes that ID. Rollback destroys a document the import never created. Track a proven create acknowledgement/token and only delete resources owned by that import transaction.

### B48 — [P2] Successful import returns a stale save version

[Source](/Users/ayush/Developer/talex/src/features/imports/import-pipeline.ts:142). Evidence: **I02**.

The helper saves version 1, materializes assets, saves version 2, then returns the first receipt's version 1. A caller using its advertised version immediately conflicts against the finalized document. Return the final save receipt and finalized identity.

### B49 — [P1] Copies and forks retain assets owned by the source draft

[Source: duplicate](/Users/ayush/Developer/talex/src/editor/document/repository.ts:106), [fork](/Users/ayush/Developer/talex/src/editor/document/document-conflict.ts:101), [native-format import](/Users/ayush/Developer/talex/src/features/imports/import-registry.ts:120). Evidence: **M02, I06** and source deletion trace.

Duplicate/fork/import a document containing `/api/uploads/source-asset`, then permanently delete the source. Copying refreshes node/document IDs but retains the original URL; deleting the source deletes its upload row/object. The surviving document now has broken images. Copy or reference-count assets and remap URLs/ownership as part of document copying.

### B50 — [P1] Reusing an upload key changes historical image content in place

[Source](/Users/ayush/Developer/talex/functions/api/uploads/[key].ts:89), [existing target reuse](/Users/ayush/Developer/talex/functions/api/uploads/service.ts:119). Evidence: **Trace**.

Upload two different image bodies with the same draft/client key. The second upload reuses the old object key/server URL and overwrites its bytes. Every older document snapshot referencing that URL now renders the replacement image. The GET response also labels that mutable URL immutable for a year, so readers can disagree. Use immutable content-versioned asset IDs and separate retry identity from replacement identity.

### B51 — [P1] Duplicating the active draft copies stale persisted content

[Source](/Users/ayush/Developer/talex/src/editor/document/repository.ts:96). Evidence: **M01**.

Edit the active draft and duplicate it before autosave. Duplicate always loads the repository's saved copy and never invokes the active owner's flush or reads its live value. The reproduction even loses the dirty title, producing `saved title (copy)` instead of the displayed title. Flush the active owner before duplication or pass it a detached live document.

## Canonical persistence validation

### B52 — [P1] Structurally invalid tables pass canonical validation

[Source](/Users/ayush/Developer/talex/src/contracts/document/schema.ts:210), [server counterpart](/Users/ayush/Developer/talex/packages/document-core/src/schema.ts:65). Evidence: **R13**.

A table containing paragraph children instead of rows/cells passes the recursive schema. The contract validates node names but no parent-child grammar for tables/code/layout. Corrupt imports/API payloads can cross storage and reach renderers/normalizers that assume another shape, losing structure or failing on reopen/export. Validate structural grammar at the persistence boundary.

### B53 — [P2] A persisted descendant can be both a text leaf and an element

[Source](/Users/ayush/Developer/talex/src/contracts/document/schema.ts:210), [text reader](/Users/ayush/Developer/talex/src/editor/document/node-utils.ts:47). Evidence: **R14**.

`{text:'leaf', type:'p', children:[{text:'hidden child'}]}` is accepted through the passthrough text branch. Readers treat it as a leaf and ignore the children, although storage retains them; Slate's text/element model is not satisfied. Use mutually exclusive text and element schemas and reject element-only fields on leaves.

### B54 — [P2] Corrupt media fields are accepted as valid saved documents

[Source: node-specific schema map](/Users/ayush/Developer/talex/src/contracts/document/schema.ts:93), [media URL reader](/Users/ayush/Developer/talex/src/lib/media-policy.ts:61). Evidence: **R15**.

An image with `url:{broken:true}` and `caption:42` passes canonical validation because media has no node-specific schema. Reopening can silently render an empty image/caption while storage reports valid V2. Validate media URL/caption shapes and persist only supported durable references.

### B55 — [P2] Empty-paragraph equality hides real layout and style differences

[Source](/Users/ayush/Developer/talex/src/editor/document/persistence-semantics.ts:74). Evidence: **R11**.

Two single empty paragraphs compare equal even with different alignments, leaf marks, and node identities. During equivalent initial-create recovery the loader can adopt remote content and mark the local revision saved, discarding those local persisted properties. Restrict equivalence to generated identity changes and compare all semantic attributes.

## Operator recovery and cleanup

### B56 — [P1] A concurrent migration loser deletes the winner's live object

[Source](/Users/ayush/Developer/talex/functions/api/admin/migrate-v2-content.ts:57). Evidence: **S10**.

Two migration runs read the same version and derive the same `schema2-<version>` target key. One wins the pointer CAS; the loser unconditionally deletes that shared target. The winning D1 row now points at missing content. Allocate per-operation target keys and check live references before compensating cleanup.

### B57 — [P2] Long-running cleanup uses an obsolete live pointer when deleting versions

[Source](/Users/ayush/Developer/talex/functions/api/admin/cleanup-draft-versions.ts:22). Evidence: **S11** with pointer change injected.

Cleanup captures `object_key` once for all pages. If the live pointer changes and the replacement candidate is older than the 15-minute grace by the time its page is processed—such as a prolonged cleanup/save/recovery interleaving—it can delete the currently referenced object. The grace reduces exposure but is not a reference check. Recheck each candidate against the live pointer immediately before deletion and coordinate with recovery writers.

### B58 — [P1] Reindex validates a migration that it never persists

[Source](/Users/ayush/Developer/talex/functions/api/admin/reindex-v2.ts:79). Evidence: **S12**.

Recover a revision-1 object after index loss. Reindex validates its migrated in-memory revision-2 copy and creates an index pointing at the unchanged revision-1 object. Normal GET then rejects that object, so the endpoint reports a recovery that cannot open. Persist a canonical immutable object and index that actual stored representation.

### B59 — [P1] Reindex chooses newest uploads without proving they were committed

[Source](/Users/ayush/Developer/talex/functions/api/admin/reindex-v2.ts:31). Evidence: **Trace**.

A failed/crashed save or unsuccessful compensation leaves a newer immutable object that never won the D1 CAS. After an index loss, reindex selects it solely by R2 upload time, restoring rejected content instead of the last acknowledged save. Record commit manifests/receipts with object identity and recover only proven committed versions; quarantine undecidable candidates.

### B60 — [P1] Reindex resets the CAS version and can accept old stale clients

[Source](/Users/ayush/Developer/talex/functions/api/admin/reindex-v2.ts:87). Evidence: **Trace**.

Recover an acknowledged high-version object after its index row is lost. Reindex always assigns version 1. A tab still holding an old version-1 document can now match that reset CAS and overwrite the newer recovered content without a conflict. Preserve a proven commit version or assign a new generation that cannot match pre-recovery clients.

## Reproduction and validation

Run the audit tests with Node (the isolated config uses one worker):

```sh
node node_modules/vitest/vitest.mjs run --config tmp/document-saving-audit-20261002/vitest.config.ts
```

On this host, Node was available at `/Users/ayush/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node`; it was not initially on PATH. Direct Bun execution of Vitest failed during dependency initialization; the Node run passed. The isolated tests live outside standard test discovery and do not change the repository's test-tier inventory.

- Type checking: passed.
- Existing suite: 422 files / 3,833 tests passed.
- Audit suite: 6 files / 53 tests passed.
- [Audit test log](/Users/ayush/Developer/talex/tmp/document-saving-audit-20261002/test-results.log).
- Production build: passed in 1m 19s, with Vite's large-chunk warning. [Build log](/Users/ayush/Developer/talex/tmp/document-saving-audit-20261002/build-results.log).

Fix order: preserve live content during navigation/discard; repair retry request identity; make deletion/import compensation non-destructive; protect native concurrent writers and history; correct migration/reindex object integrity; then unify limits and validate structural/media contracts. Keep fixes independently reviewable and convert each audit assertion into an expectation of the corrected behavior.
