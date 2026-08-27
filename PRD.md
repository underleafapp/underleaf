# PRD — Underleaf

**Status:** Living document (update when features ship or plan changes)
**Owner:** @electr1fy0
**Last updated:** 2026-08-16

## 1. Overview

Underleaf is a next-generation document editor for academic writing. Users compose
documents from visual building blocks (sections, math, code, charts, tables, …) and get a
professionally typeset PDF — compiled entirely in the browser via Typst WASM, no rendering
server required. An AI co-pilot with autonomous canvas control handles rewriting,
restructuring, and formatting. Runs as a web app and as an Electron desktop app.

- **Positioning:** the typesetting quality of LaTeX with the effortlessness of a visual editor.
- **One-liner:** *Turn messy notes and rough ideas into beautifully typeset academic PDFs — instantly, right in your browser.*

## 2. Problem & target user

Students and early-career academics fall between two bad options: Word (easy, but produces
ugly, inconsistent documents) and LaTeX (beautiful output, brutal learning curve and setup).
Underleaf removes both pains: WYSIWYG block editing + automatic, professional typesetting,
with an AI assistant that does the grunt work of rewriting and mass-formatting.

Primary audiences:
- University students writing assignments, lab reports, problem sets, and theses.
- Researchers/educators who want polished papers, resumes, or course materials without LaTeX.
- Early-career professionals building resumes and portfolios (resume-specific blocks).

## 3. Goals & success metrics

| Stage | Metric | Target |
|---|---|---|
| Activation | % of new users who compile their first PDF within session | TODO: set from PostHog baseline |
| Engagement | Weekly active compiles & DOCX exports per active user | TODO |
| Retention | Drafts re-opened within 30 days | TODO |
| Monetization | Free → premium conversion rate | TODO |

North-star: **weekly successful PDF compiles**. TODO: pull baseline numbers from PostHog/D1
before setting targets.

## 4. Scope (in)

### 4.1 Editor (block composition)
24 block types (`src/types/block.ts`): cover, section, code, image, problem, table, toc,
appendix, hr, pagebreak, math, barchart, callout, blockquote, definition, contact,
experience, education, project, shape, list, footnote, ref, bibliography. Blocks have
variants (e.g. cover: centered/minimal/academic) and markdown-flavored rich text via the
Plate-native editor. The Plate value is the persisted document model; Markdown is used
for import/export and selected-block source editing.
Per-block PNG/SVG export for most block types, rendered by a separate lazy Typst renderer
WASM loaded only on demand — never on page load.

### 4.2 AI co-pilot
- Side-by-side chat, persisted per draft (`chat_sessions`).
- SSE agent (`POST /api/agent`) with tool calling: setBlocks, addBlock, etc. — can rewrite,
  reorder, restructure the whole document; asks clarifying questions when unsure.
- Smart templating: picks visual template + PDF settings from assignment type.
- Action markers in chat so every canvas change is visible.
- Model routing: DeepSeek is premium-only; free tier uses OpenAI/Groq keys.

### 4.3 PDF pipeline
- In-browser Typst WASM compile (`typst.ts`), warmed on page load.
- Live split-view preview; sidebar status dots flag missing fields (red) and
  un-compiled changes (amber). Compile diagnostics attribute errors to culprit blocks.
- Page sizes A4/Letter/Legal/A3/A5/B5; margins compact/normal/wide/custom.
- PDF preview exposes generated Typst source for inspection; selected blocks expose a
  Markdown source editor for scoped manual edits.

### 4.4 Drafts & history
- Cloud storage (R2 + D1) via `/api/drafts/`; auto-save 1.5s debounce.
- Version snapshots every 30s and on compile (max 100/draft); undo/redo stack (50).
- Draft cap enforced client-side: 10 free / 50 premium.

### 4.5 Exports
- PDF download, DOCX export (weekly quota: 10 free / 200 premium), image compression on export.
- Markdown and HTML export (free, unlimited) with downscaled embedded raster media.
- Per-block PNG/SVG export (free, unlimited) via the lazy Typst renderer.

### 4.6 Templates & marketplace
- Built-in template registry (cover styles, PDF defaults, style defaults).
- Marketplace (`marketplace_templates`): browse, use, upvote; publishing is premium-only.
- One-click template application, single-writer draft creation via API.

### 4.7 Desktop app (Electron)
- Native menus, macOS sidebar, vibrancy, tray, deep links, notifications, file associations.
- Integrated terminals via `node-pty` (PTY codec, xterm), code runners with
  captured stdout/stderr, timeout/kill controls, and PNG/JPEG artifact
  insertion as output or figure blocks.
- Open-file handling (import DOCX via mammoth), filesystem draft storage adapter.
- Structured PDF reverse-import: deterministic text-layer extraction into blocks (headings,
  paragraphs, lists, tables, math, code, figures) with a review dialog; scanned/hybrid pages
  fall back to per-page AI vision reconstruction (authenticated users only, tiered OCR
  budget). Text-layer pages never leave the browser.

### 4.8 Accounts & billing
- Google OAuth sessions; onboarding flow; account deletion.
- Dodo payments webhooks with dunning: subscription lifecycle manages `users.plan`
  (free/premium).
- OCR with tiered daily budgets (per-user + shared total pool).

### 4.9 Observability
- PostHog product analytics, Sentry error tracking, Axiom structured logs w/ trace IDs,
  web-vitals reporting.

## 5. Plans & limits

| Capability | Free | Premium |
|---|---|---|
| Max drafts | 10 | 50 |
| Blocks / document | 50 | 500 |
| Images / document | 30 | Unlimited |
| DOCX exports / week | 10 | 200 |
| Markdown/HTML & per-block exports | Unlimited | Unlimited |
| Agent model | OpenAI/Groq (no DeepSeek) | DeepSeek + fallbacks |
| Marketplace publishing | — | ✅ |
| OCR | daily user + pool limits | daily user limit + paid fallback pool |

## 6. Non-functional requirements

- **Privacy:** PDF compilation is 100% client-side; documents never touch a rendering server.
- **Offline awareness:** connectivity banner; editing works offline, sync on reconnect.
- **Performance:** heavy libs (pdf/docx/ocr) deferred out of entry bundle; WASM warmed via
  requestIdleCallback; dev on constrained hardware (8 GB M1) — keep test memory in check.
- **Reliability:** idempotency keys for webhooks, atomic upload dedupe, stale-bundle
  auto-reload with cache-bust, session-guarded to prevent loops.
- **Security:** server-enforced ownership gates on draft writes; rate limits on API; secrets
  in CF private bindings, never client-side.

## 7. Out of scope

- Real-time multi-user collaboration (removed — legacy `draft_comments`/`draft_shares`
  tables dropped from `schema.sql`).
- Server-side PDF rendering; all compilation stays client-side.
- The removed referrals program and GitHub OAuth.
- Anything IndexedDB-based: draft storage is cloud REST or desktop filesystem only.

## 8. Open questions

- TODO: actual pricing tiers/amounts for premium (billing terms unknown).
- TODO: target metric values (see §3) from PostHog/D1 baselines.
- TODO: roadmap priorities — what ships next (e.g. more block types, template marketplace
  growth, mobile editing UX)?
- TODO: portable exports (.md/.html) and per-block exports are currently free/unlimited,
  which bypasses the DOCX weekly quota — revisit monetization alignment.
