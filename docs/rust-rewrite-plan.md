# Rust rewrite: the engine moves into the app

Goal: one Rust program. The Tauri app holds the files, history, agents, MCP
server and Typst engine itself, the page talks to it with Tauri commands and
events, and there is no local web server, no Bun and no Node at run time.
Decided with Ayush on 2026-12-06 (full rewrite, not an IPC shim).

## Shape

| Piece | Crate | What it replaces |
|---|---|---|
| Document model, V2 schema, operations, numbering, validation | `underleaf-document` | `packages/contracts`, `document-core`, `application-core` |
| Underleaf Markdown codec (compact read, insert/replace Markdown) | `underleaf-markdown` | `packages/document-export/src/underleaf-md-*` |
| Files, atomic writes, locks, history (`.<name>.history/`), library, `.uleaf` zip, uploads, trash | `underleaf-store` | `runtime-node/src/{files,history,documents,library,assets}` |
| Typst layout and PDF | `underleaf-typst` (exists) | the Node addon path |
| Claude, Codex and Antigravity hosts, setup, inline AI | `underleaf-agents` | `runtime-node/src/agent-host` |
| MCP server over stdio, headless | `underleaf-mcp` (binary `underleaf-mcp`, also linked into the app) | `packages/mcp-server`, `packages/cli` |
| Window, menus, commands, events | `apps/tauri` | `local-editor/` HTTP server |

`underleaf` the CLI becomes a thin Rust binary over the same crates (`underleaf
mcp serve`, `render`, `check`, `documents ...`), so Claude and Codex keep
working with the app closed.

## Libraries (use these, no hand-rolled versions)

- `rmcp`: the official Rust MCP SDK (tools, resources, stdio transport). Tool schemas come from `schemars`.
- `agent-client-protocol`: the Rust ACP crate, for Antigravity (`agy acp`).
- `tokio` (Tauri's runtime), `tokio::process` for agent processes.
- `notify` + `notify-debouncer-full`: file watching, replacing the Node watcher.
- `serde`, `serde_json`, `schemars`, `thiserror`, `tracing`.
- `comrak` for GFM parsing under the Underleaf Markdown dialect (fenced divs, `{#id}`, `[@key]` and the `underleaf` JSON fence are our own layer).
- `sha2`, `atomic-write-file` (atomic saves), `fs4` (file locks), `zip` (`.uleaf`), `image` (conversion), `uuid`, `similar` (text diffs).
- `tauri::ipc::Channel` for streaming (agent runs), Tauri events for file changes.

## Decision: drop the Yjs room

`packages/live-room` exists for co-editing, which was removed. What is left is
one file and its editor tabs. In Rust the page keeps the document, sends
changes to the app (`save_document`), and the app writes the file and a
history version. The watcher sends `document-changed` when anything else
(an agent, the CLI, another editor) writes the file, and the page merges it.
That removes `yrs`, slate-yjs and the Yjs wire protocol. If real co-editing
comes back, `yrs` is the library.

## Order (each step has tests against fixtures recorded from the TypeScript engine)

1. `underleaf-document`: V2 types, validation, ids, the operations the MCP uses; golden tests from `packages/document-core` fixtures.
2. `underleaf-store`: atomic write, lock, history log and objects (same on-disk format, so existing history keeps working), library listing, trash, rename, duplicate, `.uleaf` import and export, uploads.
3. `underleaf-markdown`: the codec against the existing round-trip fixtures.
4. `underleaf-mcp` with `rmcp`: the same tools, same names and budget, driven by the crates above; run against `scripts/agent-benchmark`.
5. `apps/tauri` commands for the page: files, document load and save, history, uploads, agents (Channel), inline AI, settings, document-changed events. The page's transport switches from `fetch` and WebSocket to these in one change.
6. `underleaf-agents`: Claude and Codex process hosts, setup, ACP.
7. Remove: `packages/runtime-node/src/local-editor`, `live-room`, the Bun engine and its bundling; the app ships one Rust binary plus the `underleaf` CLI binary built from the same crates.

Until step 7 the TypeScript engine stays the one that writes files, so there
is never a second writer. The Rust crates are exercised by tests and by the
CLI, then switched in.

## Status

- Step 1, started: `crates/underleaf-document` has canonical JSON and digest (checked against the TypeScript digest), structural validation, title sync, and the operations `insertNodes`, `replaceNode`, `removeNodes`, `moveNodes`, `setTitle`, `setPublishing`, `setVariables`, `replaceDocumentState`. `tests/goldens.json` is recorded from the TypeScript engine (`bun crates/underleaf-document/tests/gen-goldens.ts`) and the Rust test replays it: results, digests, error messages and failed indexes match. Still to do in this crate: nested-element operations (`replaceElement`, `removeElements`, `setText`, `setTextMarks`, `setElementProperties`, links, tables), block-specific data validation (drawing, mermaid, chart, plot, theorem, entry, bibliography, cite, ref), BibTeX, theme and style checks, numbering.
