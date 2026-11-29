# PRD — Underleaf

**Status:** Living document (update when features ship or plan changes)
**Owner:** @electr1fy0
**Last updated:** 2026-11-15

## 1. Overview

**Positioning:** Underleaf is where a document becomes submission-ready.

Chat tools and web-native doc editors (Claude Docs, for one) produce documents that people read on a screen. Underleaf produces documents that go to a journal, a thesis office, a grant portal or a printer, where the format is a rule.

**One-liner:** *Write it anywhere. Make it submission-ready in Underleaf.*

What Underleaf has that a web-native doc does not:
- Real pages: size, margins, columns, fonts.
- Numbered equations, theorems and cross-references.
- Citations with bibliography styles.
- Layout diagnostics measured in Chromium.
- Local files with no account.
- A CLI and MCP server that any agent can use.

Users compose documents from native Plate nodes (sections, math, code, charts, tables and more). A document is printed to PDF from print HTML (KaTeX math, Paged.js pagination) by Chromium. The editor uses the browser. The CLI and MCP use headless Chromium. Coding agents (Claude Code, Codex) write and edit documents through the CLI and MCP server. People review and polish them in the web editor.

Product surfaces:
- **Local product** (free, no account, works offline): the CLI and MCP create, edit, check, render and export local `.underleaf` files. `underleaf open` serves the full visual editor from the CLI on localhost with a live PDF preview. Every change is written to the file. Local templates, version history and every render format (DOCX included, no quota) work without an account. Nothing leaves the machine.
- **Cloud product** (underleaf.xyz, free account): documents sync to the account and can be edited together with teammates. Also the template marketplace and inline AI.
- Local files and cloud documents are separate. `push` and `pull` make one-way copies. Nothing stays linked. There is no desktop app.

## 2. Problem and target user

A document that must meet a spec fails in small ways. The margins are wrong, the abstract is over the word limit, a reference does not resolve, a figure has no caption, a table runs off the page. Word hides these problems until someone else finds them. LaTeX controls them, but the learning curve and setup are steep. Chat and doc tools produce text that looks fine on screen and then break at the format step.

Underleaf is the step between a draft and the submission. It gives the draft real pages, real numbering and real citations, and reports what still breaks.

Primary audiences:
- Researchers submitting to journals and conferences.
- Graduate students preparing a thesis for a thesis office.
- Applicants preparing documents for grant portals.
- Anyone sending a document to a printer, where page size and margins are fixed.
- People who draft in a chat or doc tool and need a clean, formatted final file.

Also served: students writing assignments and lab reports, and teams whose agents produce documents that must be typeset.

## 3. Goals and success metrics

| Stage | Metric | Target |
|---|---|---|
| Activation | % of new users who produce their first PDF within the session | TODO: set from PostHog baseline |
| Engagement | Weekly PDFs and DOCX exports per active user | TODO |
| Retention | Documents re-opened within 30 days | TODO |
| Monetization | Free to paid conversion rate | TODO |

North-star: **weekly submission-ready PDFs** (a PDF from a document with no error-level diagnostics). TODO: define how this is counted and pull baseline numbers from PostHog and D1 before setting targets.

## 4. Scope (in)

### 4.1 Editor (Plate composition)
The Plate value is the only persisted document model (`UnderleafDocument` V2: a Plate value plus metadata, publishing settings and variables). Supported native nodes include paragraphs, headings, lists (bullet, numbered, task), links, code blocks, images, tables, equations, charts (bar, horizontal bar, stacked bar, line, area, scatter, pie, donut), Mermaid diagrams, drawings, callouts, quotes, footnotes, table of contents, theorems and proofs, references, citations, a bibliography, dividers and page breaks. Markdown is used only at the input and output edges.

### 4.2 Submission-ready authoring
- Publishing settings: page size (A4, Letter, Legal, A3, A5, B5), margins (compact, normal, wide), one or two columns, font family and size, line spacing, justified text, page numbers, header and footer, heading numbering, equation numbering, chapter breaks.
- Page templates: Article, Conference paper (two columns, front matter spans both) and Thesis (wide margins, numbered headings, chapters on new pages).
- Front matter: title, subtitle, authors with affiliations, e-mails and ORCID iDs, abstract, keywords. Optional cover page in centered, minimal or academic layout.
- Numbered equations, figures, tables and theorems with live cross-references.
- Citations with BibTeX import and ten citation styles (IEEE, APA, Chicago author-date, MLA, Nature, Vancouver, Harvard, ACM, American Physics Society, Springer Basic).
- Authoring diagnostics (for example unresolved references) and layout-overflow diagnostics measured in Chromium. Layout measurement runs in the CLI and MCP render path.
- Bundled font catalog, set per document or per block.

### 4.3 AI and agents
- There is no in-app chat agent. Agents (Claude Code, Codex) edit documents through the CLI and MCP server, using the same native blocks as the editor.
- Inline AI (`POST /api/inline-ai`) rewrites, summarizes, fixes grammar, and drafts math, tables, charts and Mermaid diagrams for the selected node. Every proposal is shown as a diff to accept or reject. It needs a signed-in account.
- Agents never drive an open browser page. They change documents through the CLI and MCP, and open editors pick the changes up. Live co-editing is described in `docs/live-editing.md`.
- Agents read and write the Underleaf Markdown codec (GFM, math, `{#id}` block IDs, `[@key]` citations, a BibTeX fence, JSON fences for anything else). It lives in `packages/document-export` and is never stored as the document.
- The MCP `tools/list` is 12 action-based tools under a fixed token budget. New capabilities are added as actions.

### 4.4 External agents, CLI and MCP
- Website, CLI and stdio MCP share the validated native V2 document engine. Local file targets and cloud targets are the only two kinds, and they stay distinct.
- Browser-closed workflows cover document lifecycle, edits, publishing and variables, assets, templates, history, staged imports, and durable render jobs.
- Device sign-in creates a named, scoped, revocable connection. CLI and MCP share the credentials. Account Settings holds setup commands and revoke.
- A cloud change feed refreshes clean editors and document lists. Unsaved or in-flight edits use the conflict recovery flow.
- Render formats: PDF, PNG, HTML, Markdown, web page, slides and email. Word (DOCX) and LaTeX export are switched off for now. Imports are reviewed before they are committed.
- The CLI ships as a single binary with the editor embedded (`bun run build:cli-binary`). Releases go through `.github/workflows/cli-release.yml`.
- Reference docs: `docs/underleaf-cli-guide.md` and the in-product `underleaf guide`.

### 4.5 PDF pipeline
- One print renderer (`packages/document-export/src/print/`, `renderPrintHtml`) turns a document into print HTML. KaTeX typesets math and Paged.js paginates.
- The editor shows the paginated result in a live PDF pane. The browser's print dialog saves the PDF.
- The CLI and MCP print the same HTML in headless Chromium and measure layout overflow.
- Fonts come from a bundled catalog loaded as `@font-face` rules.

### 4.6 Drafts and history
- Cloud storage (R2 and D1) through `/api/drafts/`. Autosave debounces for 1.5 seconds. Saves use optimistic concurrency.
- Version history: every committed save is a version, with author and summary. A person's saves within 10 minutes fold into one entry. Restore is itself a new version. Named checkpoints are listed with versions.
- Local files keep history in `.<name>.history/` beside the file.
- Editor snapshots are taken on a 60-second interval, up to 100 per draft.

### 4.7 Exports
- PDF through the print pipeline (browser print dialog in the editor, headless Chromium in the CLI and MCP).
- Word (DOCX) and LaTeX export: switched off for now; the serializers are kept but not offered.
- Markdown, HTML and PNG render formats through the CLI and MCP.

### 4.8 Templates and marketplace
- Page templates (section 4.2) and a built-in template registry.
- Marketplace (`marketplace_templates`): browse, use and upvote. Publishing is Premium-only.
- Local templates use the reserved profile `local`.

### 4.9 Imports
- DOCX import with mammoth.
- Structured PDF reverse-import: text-layer extraction into Plate nodes with a review dialog. Scanned pages fall back to OCR and vision reconstruction for signed-in users.
- Imports are reviewed before they commit.

### 4.10 Accounts and billing
- Google OAuth sessions, account deletion.
- Dodo payments webhooks manage `users.plan`.
- Sharing by email as editor or viewer, with live co-editing in a Durable Object room.
- OCR with daily budgets (per user and a shared pool).

### 4.11 Observability
- PostHog analytics, Sentry error tracking, Axiom structured logs with trace IDs, web-vitals reporting.

## 5. Plans and limits

The table shows the limits the code enforces today. Where the pricing page or other docs differ, see section 9.

| Capability | Free | Premium |
|---|---|---|
| Blocks per document (`getBlockLimit`) | 50 | 500 |
| Images per document (`getImageLimit`) | 30 | Unlimited |
| DOCX exports per week (`docxExportLimit`) | 50 | 200 |
| PDF download | Unlimited | Unlimited |
| Marketplace publishing | No | Yes |

The pricing page also lists an Ultra tier ($20 per month). It is not a plan the code recognizes. See section 9.

**Planned direction (2026-11-04, not implemented):**
- No account needed for the CLI/MCP on local files, including rendering.
- Free account: the web editor (including opening local files in it), 3 cloud documents, 30-day history, view-only share links.
- Pro: unlimited cloud documents, full history, inline AI, DOCX/OCR import, premium and journal templates, and collaborators who can comment and edit. Only the owner pays.
- M6 below may replace this.

## 6. Non-functional requirements

- **Privacy:** local files never leave the machine. Rendering a local file uses local Chromium. Cloud documents are stored in the user's account.
- **Offline awareness:** a connectivity banner shows when the editor is offline.
- **Performance:** heavy libraries are deferred out of the entry bundle. Dev hardware is an 8 GB M1, so keep test memory in check.
- **Reliability:** idempotency keys for webhooks, stale-bundle auto-reload with a cache-bust and a session guard.
- **Security:** server-enforced ownership checks on draft writes, API rate limits, secrets in Cloudflare private bindings.

## 7. Roadmap

The plan is in `docs/submission-ready-plan.md`.

| Milestone | What | Status |
|---|---|---|
| M1 | Preflight against a format spec: `underleaf check <doc> --against <spec>` and an MCP action report every way a document breaks a named format. Three generic built-in specs (article, two-column conference, thesis). | In progress |
| M2 | Positioning in the product docs (this file and `FEATURES.md`). | This revision |
| M3 | Import from Claude Docs and chat exports (Markdown and Word), then suggest a page template and run M1's preflight. | Planned |
| M4 | LaTeX source export (`render --format latex`, `.tex` plus `.bib`) and clean Word source export. Unsupported content becomes a visible comment and a diagnostic. | Built, then switched off (not offered in the CLI, MCP or editor) until we want to support it. |
| M5 | Hosted render API: template plus JSON variables in, PDF out, priced per render. Reverses the "server-side rendering" non-goal. | Awaits an owner decision. Do not start. |
| M6 | Pricing: a per-document "submission pass" next to the subscription, and no DOCX counts or block counts as the paywall. | Awaits an owner decision on prices. Do not start. |

Rule for format specs: a spec that names a real publisher, funder or university must cite its public source and contain only rules stated there. Built-in specs in M1 are generic.

## 8. Out of scope

- A general-purpose collaborative doc editor. Underleaf is for documents that must meet a format.
- A desktop app, or any browser bridge that lets agents drive an open page. The local editor is the same web editor served by the CLI. Agents change files, not pages.
- Collaboration, sync, inline AI or the marketplace in the local editor. Those are cloud features.
- Two-way sync between a local file and a cloud document. Copies are one-way.
- Server-side PDF rendering for the editor. The editor prints in the user's browser. (M5 would add a hosted render API and needs an owner decision.)
- The removed referrals program and GitHub OAuth.
- Anything IndexedDB-based: the web editor stores drafts through the cloud REST API only.
- Typst. It was removed from the editor, serializer and build.

## 9. Open questions

Numbers and claims where the docs and the code disagree. None is resolved here.

- **DOCX exports per week, Free:** the previous PRD said 10. The code (`docxExportLimit` in `functions/api/_services/exports/docx/service.ts`) and `src/components/pricing-section.tsx` say 50. Which is intended?
- **Ultra tier:** `pricing-section.tsx` lists Ultra at $20 per month (unlimited DOCX, unlimited drafts and version history). `docxExportLimit` returns 0 for any plan other than free or premium, `Plan` in `src/lib/plan-limits.ts` has no Ultra, and the landing FAQ says "Ultra is coming soon". Is Ultra a real plan?
- **Premium blocks per document:** the pricing page says unlimited. `getBlockLimit` returns 500. Which is intended?
- **Saved documents cap (10 free, 50 premium):** the pricing page and FAQ state it. The previous PRD said it is enforced client-side. No enforcement was found in the code. Is the cap enforced anywhere?
- **Premium price and trial:** $5 per month with a 7-day trial appears in the pricing page and FAQ. No billing terms are recorded elsewhere. Confirm.
- **Anonymous limits:** `getImageLimit` allows 10 images for anonymous users. This is not in any doc.
- **Version history:** the pricing page lists unlimited version history under Ultra only, and version history is a cloud feature for all accounts today. The previous docs said snapshots every 30 seconds and on compile; the code interval is 60 seconds and there is no compile step. Which plan gets which history depth?
- **Custom margins:** the previous docs listed custom margins. The publishing schema allows only compact, normal and wide.
- **AI model routing:** the previous PRD said DeepSeek is premium-only and the free tier uses OpenAI and Groq. The pricing page says "basic" and "advanced reasoning" models. This was not re-verified against the code.
- **Undo depth:** the previous docs said 50 undo steps. Not found in the code.
- **Keyboard shortcuts:** the previous docs listed Ctrl+Alt+N (new draft), Ctrl+Enter (compile) and Ctrl+Shift+Enter (download PDF). The help page lists different shortcuts, and no compile step exists. The help page is the source for the shortcut list.
- **Per-node PNG and SVG export:** claimed before, and unverified. The old Typst renderer that produced it was removed. Is it still a feature?
- **Metric targets:** values for section 3 from PostHog and D1 baselines.
- **Export monetization:** Markdown, HTML and PNG renders are free and unlimited, which bypasses the DOCX quota. M6 may address this.
- **Unverified in the editor UI:** the exact cover page fields (registration number, university details), the 10-item draft quick-switcher, and mini-previews in the sidebar. They were removed from FEATURES.md until confirmed.
