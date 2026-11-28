# Live co-editing between people and agents — design

Status: rollout steps 1–5 and agent auto-preview implemented (4 November 2026). People's cursors and selections are shared through awareness and drawn over the editor (`src/features/live/remote-cursor-overlay.tsx`). Collaborators are built: the owner shares a document by email as an editor or viewer (`document_members`, migration 054; `functions/api/sharing/`), members reach the draft, version-history and room routes as the owner after a role check, and viewers join rooms read-only. Agent presence and the agent activity list with Reject are not built yet, and agents still only reach their own account's documents.

## Where the code is

| Piece | Location |
|---|---|
| Room core: Y.Doc ⇄ V2, block diff, ID repair, the room, wire protocol, client | `packages/live-room/src/` |
| Engine hook that lets a room merge a stale agent write | `acceptsExpectation` in `packages/application-core/src/ports/documents.ts` |
| Durable Object host | `functions/api/live/document-room.ts`, deployed by `workers/document-room/` (`bun run deploy:rooms`; `bun run dev` starts it locally) |
| Routes: `/api/live/documents/:id`, `/api/live/sessions[/:id[/connect]]` | `functions/api/live/routes.ts`, `functions/api/routes/live.ts` |
| Agent writes through the room | `handleAgentDocumentOperations` in `functions/api/agent/cloud-routes.ts` |
| Editor binding and session loading | `src/features/live/` and the `/live/$sessionId` route |
| Local editor: loopback server, in-process room and file bridge for `underleaf open`, MCP `open`/`close_session` | `packages/runtime-node/src/local-editor/` |
| Auto-preview and `render --watch` | `packages/runtime-node/src/render/preview-writer.ts` |

Without the `DOCUMENT_ROOMS` binding, every route reports live editing as unavailable and the editor keeps its REST autosave path.

## Decisions

These are settled; the rest of the document follows from them.

1. **One editor, two products.** The same web editor runs on underleaf.xyz (cloud) and from the CLI on localhost (local, `underleaf open`). There is no desktop app and no browser bridge that lets agents drive an open page.
2. **Two kinds of document, kept separate.** A local `.underleaf` file lives on disk; a cloud document lives on underleaf.app. Nothing links them. `underleaf push` / `pull` (MCP `underleaf_copy`) make one-way copies.
3. **Local files open in a local room.** `underleaf open` hosts the room in the CLI process (`LiveRoom` with `persistence: "bridge"` and an in-process file bridge) and serves the editor on 127.0.0.1. The file stays the stored copy. No account or network is needed, and nobody else can join: collaboration is a cloud feature. (Superseded 2026-11-06: local files used to open through a cloud session room; the `/api/live/sessions` routes and the Durable Object's session kind are no longer used by the CLI.)
4. **Yjs from the start.** Collaboration between people is a paid feature, so the merge layer is a CRDT, not a block-level merge we would later throw away.
5. **A thin room.** The room relays, stores and applies agent writes. It does not run a full editor, and it validates at snapshot time, not on every update.
6. **Clients compile.** The browser compiles PDFs with Typst WASM; the CLI compiles with its bundled Typst. No server-side rendering.

## Problem

The editor is where people edit comfortably; the CLI and MCP server are where agents build documents. Today the two only meet through persisted versions:

- The editor polls `/api/changes` every 3 seconds (`src/editor/document/use-document-change-feed.ts`). When an agent commit lands and the editor has no unsaved edits, `reloadRemoteDocument` replaces the whole Plate value and clears undo history. With unsaved edits, the person gets a conflict dialog. Nothing streams while the agent works, edits never merge, and neither side knows where the other is.
- A local file can't be seen in the editor at all.

We want: open a document anywhere, watch an agent build it with the PDF updating live, keep editing anywhere in it, and invite co-authors, with everyone's edits merged.

## Goals

1. Agent operations appear in open editors within about 100 ms of being committed, without a whole-document reload, without losing the person's selection, and without clearing their undo history.
2. People and agents edit the same document at the same time. Edits to different blocks never conflict; edits to the same text merge at character level.
3. Every change is attributed. A person can undo their own edits or reject an agent's change without touching anyone else's.
4. Presence both ways: people see where an agent is working; agents can read where people are.
5. Cloud documents and local files open in the editor through the same code path.
6. The V2 persistence boundary is unchanged. Stored documents remain Zod-validated V2 Plate JSON with unique node IDs, and Markdown stays an I/O codec.

## Non-goals

- Sharing and permissions UI. The room supports several people; who may join is a separate piece of work.
- Collaboration on local files. Push the file to the cloud to share it.
- Replacing the REST draft API. It stays for documents nobody has open.

## Overview

```
 Editor (underleaf.app)          Editor (co-author)          CLI file bridge
   Plate + Yjs binding             Plate + Yjs binding         (local files only)
          │ WebSocket                     │                          │
          └──────────────┬────────────────┘──────────────────────────┘
                         ▼
 ┌───────────── DocumentRoom (one Durable Object per document) ─────────────┐
 │ Y.Doc (live state) + update log                                          │
 │ awareness (presence: people and agents)                                  │
 │ agent writes: V2 engine → block diff → one attributed Yjs transaction    │
 │ snapshotter: Y.Doc → slate-yjs → ID repair → V2 validation → storage     │
 └──────────────────────────────────▲───────────────────────────────────────┘
                                    │ stub.applyOperation()
           /api/agent/operations (cloud documents)
```

The room logic lives in `packages/live-room`, which depends on no transport or storage. The only host is a Cloudflare Durable Object.

## Why Yjs

Merging concurrent rich-text edits correctly is the hard part. Plate has a first-party Yjs integration built on slate-yjs, and Yjs gives us, out of the box, what goals 2–4 need:

- **Character-level merging** with automatic convergence.
- **Origins on every transaction**, so `Y.UndoManager` can track one origin. "Undo my edits" and "reject this agent change" are supported features rather than history surgery.
- **Awareness**, an ephemeral presence channel.

The Y.Doc is room working state only. It is never the stored document.

New dependencies: `yjs`, `y-protocols`, and the Plate Yjs integration at the version matching the other `@platejs/*` packages. Check the bundle impact with `bun run check:bundle`; the Yjs code loads only when an editor joins a room.

## The room (`packages/live-room`)

### State

- `ydoc`: the Y.Doc, plus a `Y.Map` for title, publishing and variables.
- `head`: the last V2 document that passed validation, with its revision. Agent operations are evaluated against it.
- `persisted`: the server version of the last saved snapshot.
- `awareness`: presence for every connected person and every agent active in the room.

### Accepting edits from editors

Editors send Yjs updates. The room applies each one to `ydoc`, tagged with the sender's origin (`{ kind: "person", userId, connectionId }`), appends it to the update log and broadcasts it. Clients normalize, as Plate already does. The room does **not** run a headless Plate editor and does not validate per update.

### Snapshots and validation

The room snapshots:

- 1.5 seconds after the last change, matching the current autosave;
- immediately after every agent operation, because the agent's receipt is returned only once the write is durable;
- when the last connection leaves, and before a Durable Object is evicted.

Each snapshot:

1. Converts the Y.Doc to Slate JSON with slate-yjs. This is pure and needs no DOM.
2. Repairs duplicate node IDs (below).
3. Validates the result with `UNDERLEAF_DOCUMENT_SCHEMA`.
4. If valid, it becomes `head` and is saved through the existing draft commit path (R2 object, D1 index, version bump, change feed) with the usual `clientVersion` check.
5. If invalid, nothing is saved: the last valid version stays stored, and the room reports which block is broken to every editor. It never silently drops anyone's edit.

So stored documents are always valid V2, while live state may briefly be imperfect.

### ID repair

Concurrent splits, pastes and duplications can merge into two nodes with the same `id`, and each client's normalization can't see the others. At snapshot time the room resolves it deterministically: among nodes that share an ID, the one with the earliest Yjs item ID keeps it; every other copy gets a new ID derived from its own Yjs item ID. The repair is one `system`-origin transaction, broadcast like any other. Cross-references, citations and comment anchors keep pointing at the surviving original.

### Applying agent operations

The operation engine in `application-core` stays pure and evaluates on V2 JSON. The room adds one step after it:

1. **Evaluate against `head`**, not the revision the agent last read. Operations address blocks by ID, so they keep their meaning while other blocks change. If `expectedRevision` no longer matches and the operation touches a block a person changed since then, return the existing `conflict` outcome so the agent re-reads, exactly as today.
2. **Turn the result into a Yjs change.** From the engine's `ChangeSet`, insert and remove blocks structurally; for updated blocks, diff text leaves at character level and set element properties individually, so a person's concurrent typing in the same paragraph survives.
3. **Attribute it.** All of it runs in one transaction with origin `{ kind: "agent", actorId, actorName, operationId }`. That transaction is what "reject this change" undoes.
4. **Snapshot and record the receipt** through the same storage path as today, so retries with the same `operationId` stay idempotent.

`insertMarkdown` and `replaceWithMarkdown` need nothing new: `expandOperations` turns them into native operations before the engine runs.

If step 2 proves unreliable for some node type in the spike, fall back to replacing that whole block. That only loses character-level merging for agent edits; collaboration between people is unaffected.

### Opaque nodes

Charts, tables, math and other structured nodes keep their JSON properties as whole values: last write wins per node. Field-by-field merging can come later per node type if users need it.

### Presence

```ts
{ kind: "person" | "agent", name: string, color: string,
  selection?: RelativeRange,          // people: Yjs relative positions
  focusBlockId?: string,              // agents: block they are operating on
  status?: "reading" | "editing" | "idle", activity?: string }
```

Agents don't hold a socket. The room sets an agent's awareness when it applies an operation from that agent and clears it after 10 seconds of inactivity. Presence, agent status and the activity list ship after the core works.

## Cloud host

- **Durable Object** `DocumentRoom`, keyed by `documentId`, in a small companion Worker under `workers/document-room/`, bound into the Pages project with `script_name`. Its storage holds only the Yjs update log, compacted at each snapshot, so a room evicted while dirty can recover.
- **Connection**: `GET /api/live/documents/:id` upgrades to a WebSocket after the session check and an ownership check, then forwards to the Durable Object.
- **Agent writes**: `functions/api/agent/cloud-routes.ts` keeps validation, auth, receipts and Markdown expansion. Its repository's `commitMutation` calls `stub.applyOperation(request)`. Every cloud write for a document then goes through its Durable Object, which becomes the single writer that orders them, even when no editor is connected.
- **Change feed**: unchanged. Snapshots go through `commitDraftSave`, so `/api/changes` keeps working for document lists and tabs that aren't in the room. Editors in the room ignore feed entries the room already delivered.

## Local files in the editor

`underleaf_document open` (MCP) / `underleaf open` (CLI) on a local file:

1. Starts a room for the session, seeded from the file. The session is tied to the signed-in account; the room is discarded when the session ends.
2. Keeps the CLI or MCP process attached as the file's **bridge**: an ordinary Yjs client of the room.
3. Returns a normal underleaf.app URL, which opens in Claude Code's browser pane or any browser.

The bridge:

- holds the file lock for the session;
- writes the file atomically (temporary file, then rename) after every room snapshot, and ignores watcher events for digests it wrote itself;
- watches the file for outside changes (a `git checkout`, another editor) and pushes them into the room as an `external`-origin transaction, using the same block diff as agent writes; an invalid file is reported in the editor, not merged;
- routes agent CLI/MCP writes to that file through the file, so there is one write path.

If the bridge disconnects, the editor shows "not saving to disk" and keeps working; when the bridge reconnects it writes the latest snapshot. Content passes through underleaf.app during the session, which the open command states.

## Editor changes

- **Joining**: on load the editor connects to the room, waits for the initial sync and binds Plate to the Y.Doc. If the room can't be reached, it falls back to today's autosave and change-feed path and says live editing is unavailable.
- **Autosave**: inside a room the room saves; the editor doesn't. The autosave state machine gains a `live` phase that shows the room's save state.
- **Undo**: Plate's history is replaced by a `Y.UndoManager` limited to the local person's origin.
- **Agent changes**: changed blocks get a brief highlight and an author chip; each agent transaction appears in an activity list with **Reject**.
- **Page view**: the editor itself is the page view, so it updates live. PDFs come from Export/print.

## CLI and MCP surface

Respect the tool budget (`tool-budget.test.ts`) by adding actions, not tools:

- `underleaf_document` action `open`: opens a cloud document or starts a local-file session; returns `{ url }`.
- `underleaf_read` action `presence`: who is in the room, their focus blocks and selections, so an agent can avoid the paragraph a person is typing in.
- `underleaf_document` action `status`: sets the agent's activity text ("Drafting related work").
- Writes are unchanged.

Long guidance about working alongside a person goes in a new `underleaf://guide/live` resource.

### Auto-preview for agents

Separately from the room, and with no account needed: after every successful write to a local file, the MCP server re-renders `<name>.pdf` beside it, debounced to about 1 second and cancelling any render in progress. The PDF is written atomically, a failed render is reported in the next write result and never fails the write, and the write result includes the PDF path. The CLI gets `underleaf render --watch` for a person to run in a terminal; the agent guide tells agents to start it in the background.

## Rollout

1. **Spike** (below). Go or no-go on the design.
2. **`packages/live-room` core** with an in-memory host for tests: Yjs state, agent operations as Yjs transactions, snapshot validation and ID repair.
3. **Durable Object host** and `/api/live`, behind a flag, for cloud documents. Editor joins rooms; falls back when unavailable.
4. **Route all cloud agent writes through the Durable Object.**
5. **Local-file sessions**: `open` plus the CLI/MCP bridge.
6. **Presence, agent status, activity list and Reject.**
7. **Collaborators** (Pro): invites and permissions on top of the room.
8. Remove the fallback-only code from the default path once rooms have been stable for a release; keep the fallback itself for outages.

Auto-preview for agents is independent and can ship at any point.

## Spike

On the largest benchmark document (`bun run perf:documents`):

1. Plate's Yjs integration round-trips every node type: tables, math, Mermaid, charts, images, bibliography.
2. An agent operation becomes a minimal Yjs change while a person types in the same paragraph, and the typing survives.
3. Durable Object memory and CPU stay within limits with a Y.Doc plus one V2 snapshot.

If these hold, the rest is product work.

## Testing

Following `TEST_TIERS.md`:

- **Unit** (`live-room`): agent operations onto a Y.Doc for every operation type; character-level merges in an updated paragraph; metadata in `Y.Map`; snapshot equals `head`.
- **Adversarial**: concurrent splits, pastes and duplicates (ID repair); merges that produce invalid V2 content (the last valid version stays stored and the block is reported); an agent operation racing a person's edit to the same block; Reject after a person edited the same block; outside file changes during a session; replay of the same `operationId`.
- **Convergence fuzzing**: random interleavings of person edits and agent operations across simulated clients; every client and the room end with identical, schema-valid content and unique IDs.
- **Contract**: the operation API returns identical results with and without a room.
- **Integration**: Durable Object eviction with unsaved working state; bridge disconnect and reconnect.

## Risks and open questions

- **Invalid merges.** Two valid edits can merge into invalid V2 content. Keeping the last valid version is safe, but how often it happens is unknown until fuzzing runs.
- **Durable Object cost.** Every open document holds a Durable Object, including free users'. It is cheap, but it is the one per-user server cost this adds.
- **Bundle size.** Yjs and the Plate integration must stay out of the entry bundle.
- **Attribution in history.** Origins live only in the room. If version history should show who wrote what, it has to be stored with snapshots. Undecided.
