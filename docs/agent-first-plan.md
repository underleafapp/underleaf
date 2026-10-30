# Agent-first Underleaf: implementation plan

## Goal

Underleaf trades fine-grained control (raw Typst/LaTeX) for much faster,
verified PDF building with a fixed set of blocks. Two front doors must use the
same blocks:

- **Web editor:** Markdown shortcuts, paste and `/` commands produce blocks.
- **External agents** (Claude Code, Codex) through the CLI or MCP: same
  blocks, few tokens, and little or no visual checking.

Principles:
- **One vocabulary.** The block syntax a person types or pastes on the web is
  the syntax an agent writes. Storage stays V2 Plate JSON; Markdown is only
  an input/output format at the edges (AGENTS.md's no-legacy-bridge rule
  still holds for storage).
- **Report problems before rendering.** Anything that can go wrong is a
  schema error or a block-scoped diagnostic, ideally returned when the agent
  writes, before it renders.
- **Measure tokens.** Tool definitions, reads and writes have budgets that
  are enforced by tests.

## Baseline (2026-10-30)

| Metric | Today |
|---|---|
| MCP tools | 72 |
| MCP `tools/list` size | ~79 KB ≈ 22,600 tokens, loaded before any work |
| In-app agent tools in that list | ~7.4 KB (`underleaf_ai_*`) |
| Write format | Verbose Plate JSON with explicit `children: [{ text: "" }]` and IDs |
| Pre-render checks | Refs and citations on every write; equations only at render |
| Layout checks | Node render path only; the browser PDF panel shows none |

## Decisions taken in this plan

- **Remove the in-app chat agent:**
  - the chat sidebar UI
  - the `/api/agent` turn, steer and cancel routes and their
    model/queue/session code
  - the `/api/sessions` chat sessions
  - the CLI/MCP `ai` commands that drive it

  **Keep:**
  - inline AI (`/api/inline-ai`, Mermaid proposals, inline suggestion review)
  - the cloud document routes under `/api/agent/documents`,
    `/agent/capabilities`, `/agent/operations` and `/changes`, which the
    CLI and MCP use
  - agent tokens and device authorization

  Existing D1 chat tables are left in place. Dropping user data is a
  separate decision.
- **Remove the document diff viewer** (`src/features/document-diff`). Keep
  `src/editor/document/diff.ts`: inline AI's suggestion review uses it. The
  MCP history diff for agents stays.

## Parts

Each part is implemented and committed on its own, then reviewed. Every part
must pass `bun run typecheck`, the focused tests it touches, then
`bun run test:run`. Run one Vitest process at a time (8 GB machine).
`bun run check:architecture` may add no new failures. Today's known
failures are `block-draggable.tsx` growth, `block-menu.tsx` size, and one
forbidden edge.

### Part 1 — Remove the in-app AI chat agent

**Scope:**
- **UI:**
  - `src/components/agent-chat*`, `chat-input*`, `chat-sidebar*` and
    `agent-controller*`
  - `src/features/agent-runtime/*`
  - the agent's integration points in `document-editor-page.tsx`,
    `document-editor-header.tsx`, `action-registry.ts` and the editor
    platform commands
- **Desktop menu:** desktop menu actions for the agent (`src/lib/desktop-menu-actions.ts`,
  `electron/menu.ts`). Keep `electron/menu.test.ts` passing.
- **API:**
  - The `/agent` POST route and the turn cancel/steer routes in
    `functions/api/routes/agent.ts`.
  - Every module under `functions/api/agent/` reachable only from them: the
    model, providers, queue, run/start/resume turn, steering, stream,
    tools/tool-*, worker-*, prompts, title generator, session, messages and
    similar files.
  - Decide by import reachability from the kept routes (`cloud-routes`,
    `cloud-lifecycle*`, `change-feed`, `cloud-repository`,
    `cloud-document-list`), not by name.
  - The `/api/sessions` routes and services, if only the chat uses them.
- **CLI/MCP and contracts:**
  - `underleaf_ai_*` MCP tools
  - `underleaf ai …` CLI commands
  - `packages/runtime-node/src/ai/*`
  - agent-protocol contracts used only by them
- **Docs:** remove the in-app agent from AGENTS.md, PRD.md, FEATURES.md and
  `docs/underleaf-cli.md`.

**Done when:**
- Nothing imports the removed modules.
- Inline AI, cloud document routes, CLI document/render commands and MCP
  document tools still work and are tested.
- The bundle shrinks; report the before/after from `bun run build:budget`.
- Test-tier inventory and the architecture baseline are updated for deleted
  files.

### Part 2 — Remove the document diff viewer

**Scope:**
- `src/features/document-diff/*` and its uses in `document-editor-page.tsx`.
- Any toolbar, menu or history buttons that open it.
- Tests that cover only the viewer.
- Keep `editor/document/diff.ts` and its tests (inline AI uses them).

**Done when:**
- The viewer is gone.
- Inline AI suggestion review still works.
- Typecheck, tests and the architecture check are clean.

### Part 3 — Lean MCP surface with an enforced token budget

**Scope:**
- **Consolidate the tools to about 15–20.** Group by noun with an `action`
  argument:
  - `underleaf_document` (read, create, rename, duplicate, star, trash,
    restore, delete, link)
  - `underleaf_apply` (operations)
  - `underleaf_render`
  - `underleaf_job`
  - `underleaf_asset`
  - `underleaf_history`
  - `underleaf_template`
  - `underleaf_import`
  - `underleaf_sync`
  - `underleaf_auth`
  - `underleaf_describe` (capabilities, node schema, fonts, formats,
    presets)
- **Descriptions:**
  - Shorten them.
  - Move long guidance into MCP resources:
    - `underleaf://guide/academic` (generated from
      `document-core/src/authoring.ts`)
    - `underleaf://guide/operations`
  - Input schemas stay strict.
- **Budget test:** add a test that fails if `tools/list` exceeds 8,000
  tokens (estimated as characters ÷ 3.5), in the style of the bundle budget.
- **CLI:** commands stay as they are. Ensure `--help --json` output per
  command is short.

**Done when:**
- `tools/list` is at most 8k tokens.
- All previous capabilities remain reachable.
- MCP integration tests are updated.
- `docs/underleaf-cli.md` lists the new tools.

### Part 4 — BibTeX import

**Scope:**
- **Parser:** a deterministic BibTeX → `BibliographyEntry[]` parser in
  `packages/document-core/src/bibtex.ts`, either a small dependency-free
  parser or a vetted small library. It must handle:
  - `@article`, `@inproceedings`, `@book`, `@incollection`, `@phdthesis`,
    `@mastersthesis`, `@techreport`, `@misc` and `@online`
  - braces, quotes, `#` concatenation and `@string` macros
  - common LaTeX accents (`{\"o}`, `\'e`) mapped to Unicode
  - authors split on `and`, with "Family, Given" normalization

  Unsupported fields are reported as diagnostics, never silently dropped.
- **Surfaces:**
  - an operation `importBibtex { bibliographyId?, bibtex }` that creates or
    merges into the single bibliography and reports key collisions
  - CLI `underleaf bibliography import --bibtex refs.bib`
  - the MCP `underleaf_apply` operation
  - web: paste or drop a `.bib` file into the bibliography block editor

**Done when:** a corpus test of about 30 real-world BibTeX entries parses
into valid entries, renders in ieee and apa without error, and round-trips
keys exactly.

### Part 5 — Compact authoring format, shared with the web

The largest token saving. Agents read and write an Underleaf Markdown
dialect. It is the same grammar the web editor accepts from paste and
typing shortcuts. It uses pandoc/pandoc-crossref conventions that agents
already know.

**Grammar:**
- Standard GFM for headings, lists, emphasis, links, code and tables.
- `$…$` inline math and `$$…$$` display math.
- `![caption](url)` for images, `[^n]` for footnotes.
- `{#id}` after a heading, `$$…$$`, image or table sets the node ID, so the
  ID is stable and addressable.
- **Citations:**
  - `[@key]`, `[@key, p. 4]` and `[@a; @b]` are citations.
  - A bare `@key` is a ref when `key` is a node ID in the document,
    otherwise a prose citation.
- A fenced ` ```bibtex ` block becomes the bibliography (Part 4 parser).
- Existing extension tags (callouts, Mermaid, page breaks) keep their
  current form.

**Surfaces:**
- **Read:** `document read --format compact` / MCP
  `underleaf_document {action: "read", format: "compact"}` returns this
  Markdown with `{#id}` on every block. Pagination and revision behave as
  today.
- **Write:**
  - Operations `insertMarkdown { afterId?, markdown }` and
    `replaceWithMarkdown { nodeIds, markdown }` convert deterministically
    through the same codec the web uses (`markdownToPlateValue` plus the
    new rules).
  - Missing IDs are generated deterministically from the operation ID, so
    retries are idempotent.
  - Conversion problems come back as diagnostics on the inserted blocks.
- **Web:**
  - Pasting this Markdown produces the same blocks.
  - Typing shortcuts (`$$`, `[@`) map to the same nodes.

**Done when:**
- A parity test converts the same Markdown through the web paste path and
  the agent operation path to identical V2 content, apart from IDs.
- The sample paper in compact form is at least 3× smaller in tokens than its
  JSON read. Measure and record it in the docs.
- Round trip: V2 → compact → V2 preserves every academic block and node ID.

### Part 6 — One fast check, everywhere

**Scope:**
- **One check function.** `checkDocument(content, publishing)` in
  `packages/document-export` combines:
  - the schema
  - `referenceIssues`
  - equation conversion (`unknownMathIdentifiers`)
  - academic-profile warnings (blocks the profile says to avoid)

  It runs in milliseconds with no compiling.
- **Every write runs it.** Inject it into the operation service as an
  optional port, so local (runtime-node) and cloud (functions) writes return
  equation problems along with reference problems.
- **Agents can call it.** Add `underleaf check` (CLI) and
  `underleaf_describe`/`underleaf_document` check (MCP), returning only
  diagnostics.
- **The browser preview reports layout.** The browser compile path
  (`src/editor/export/typst/compile-worker.ts`) queries layout probes. The
  editor PDF panel shows the same block-scoped `typst-layout` and
  validation diagnostics as the CLI, with click-to-block.

**Done when:**
- The same document yields the same diagnostics from the CLI check, MCP
  check, write results and the browser panel. A test covers it.

### Part 7 — Web parity for references and citations

**Scope:**
- **Shared numbering.** A numbering function in document-core that assigns
  figure, table, equation and section numbers by Typst's rules. Contract
  tests check it against the compiled PDF.
- **Editor chips** show the real numbers ("Figure 2", "[3]").
- **Insert pickers:**
  - `/` command "Reference": a picker over referenceable blocks, with
    numbers and captions.
  - `/` command "Cite": a picker over bibliography keys, with a locator
    field.
  - Typing `[@` opens the cite picker.
- **Bibliography editor:**
  - an entry table editor replaces the JSON-only editor
  - BibTeX paste (Part 4)
  - the uncited-entries hint

**Done when:**
- A person can produce the same refs and citations as an agent without JSON.
- Numbering parity tests pass.

### Part 8 — Academic front matter, theorem blocks and templates

**Scope:**
- **Front matter:**
  - `publishing.frontMatter { title, subtitle, authors[{ name,
    affiliations[], email?, orcid? }], affiliations[], abstract, keywords[],
    date? }`, rendered by the template.
  - Authoring is the same in web (a settings panel) and agents
    (`setPublishing`).
- **Theorem-like block:**
  - `theorem` container block, with `kind` (theorem, lemma, proposition,
    corollary, definition, remark, example, proof) and an optional `title`.
  - Children are blocks.
  - Numbering is shared per kind as in amsthm. Proof is unnumbered and ends
    with ∎.
  - It can be referenced ("Theorem 2").
- **Templates as presets:** `article` (one column), `conference`
  (two-column, 10pt), `thesis`. Two-column is the narrow-width stress case.
- **Layout probes:** extend them to tables, code blocks and images.
- **Contract tests:** run the reference and equation suites under every
  template.

**Done when:**
- Every academic block passes its contract tests on every template.
- The academic profile and the docs are updated.

### Part 9 — Measure and document

**Scope:**
- **Token measurement script.** `scripts/agent-budget.mjs` measures and
  records:
  - `tools/list` tokens
  - compact vs JSON read tokens for the sample paper
  - the operation count to build the sample paper from scratch
- **Doc updates:** `docs/underleaf-cli.md`, `docs/academic-references.md`,
  AGENTS.md.

**Done when:** the numbers above are recorded against the baseline.

## Order and execution

1. Part 1 and Part 2 come first; removing the AI tools shrinks Part 3's
   work.
2. Part 3.
3. Part 4, then Part 5 (Part 5 uses the BibTeX parser).
4. Part 6.
5. Part 7, after Parts 5 and 6.
6. Part 8.
7. Part 9.

Each part goes to one implementer (Sonnet, medium effort), who commits it.
A separate reviewer (Sonnet, medium effort) then reviews that commit, fixes
confirmed problems in a follow-up commit, and reports what it left alone.
Only one writer works in the checkout at a time.

## Results

Measured numbers live in [agent-budget.md](agent-budget.md); regenerate them
with `bun scripts/agent-budget/measure.ts --write`.
