# Submission-ready direction: handoff plan

**Status:** in progress (started 2026-11-14). **Branch:** `v2`. **Audience:** coding agents (Sonnet 5.5) picking up one milestone at a time.

## Why this exists

Claude Docs (beta, September 2026) covers the general "AI writes a document and people co-edit it" product. Underleaf no longer competes there. The new position:

> **Underleaf is where a document becomes submission-ready.** Claude Docs and chat tools produce documents people read on a screen. Underleaf produces documents that go to a journal, a thesis office, a grant portal or a printer, where the format is a rule.

What Underleaf has that a web-native doc does not: real pages (size, margins, columns, fonts), numbered equations/theorems/cross-references, citations with bibliography styles, layout diagnostics measured in Chromium, local files with no account, and an MCP/CLI that any agent can use.

## Rules for every agent

- Read `AGENTS.md` and `CLAUDE.md` first. They are the source of truth for commands and conventions.
- Work on one milestone only. Do not touch files another milestone owns (see "Owns" below).
- Do not commit, push, or switch branches. Leave changes in the working tree and report them.
- The dev machine has 8 GB. Run one Vitest process at a time, targeted at the files you changed (`bunx vitest run path/to/file.test.ts`). Do not run `bun run test:run` or `bun run build` unless the milestone says so.
- New test files must match a tier suffix in `TEST_TIERS.md`.
- `bun run typecheck` has a known failure (missing `ws` types in `packages/runtime-node/src/live/file-session.ts`). `bun run check:architecture` has known flags listed in `CLAUDE.md`. Do not fix or count those.
- Production modules stay under 500 lines. No barrel exports. Zod v4.
- The MCP `tools/list` must stay under the token budget (`packages/mcp-server/src/tool-budget.test.ts`). Add capabilities as `action`s on existing tools; put long guidance in `underleaf://guide/*` resources.
- **Never invent an institution's rules.** A format spec that names a real publisher, funder or university must cite the public source it was taken from and contain only rules stated there. If a rule cannot be verified, leave it out.
- Finish with a short report: files changed, tests run with results, what is not done.

## Where things are today

| Thing | Location |
|---|---|
| `check` CLI command and its help | `packages/cli/src/commands/`, `packages/cli/src/help-commands.ts` |
| Authoring diagnostics (unresolved references, etc.) | `packages/document-core/src/authoring.ts` |
| Layout overflow measurement (`layout-overflow-*`) | `packages/runtime-node/src/render/print-pdf.ts` |
| Page templates (Article, Conference paper, Thesis) | `packages/document-core/src/publishing-templates.ts` |
| Publishing settings schema (page size, margins, font) | `packages/document-core/src/schema.ts` |
| Render formats (`pdf`, `png`, `html`, `markdown`, `docx`) | `packages/runtime-node/src/runtime.ts`, `jobs/requests.ts` |
| Underleaf Markdown codec | `packages/document-export/src/underleaf-md-*.ts` |
| Import pipeline (review then commit) | `packages/runtime-node/src/` import services, MCP `underleaf_import` |
| MCP tools | `packages/mcp-server/src/tools/` |
| CLI guide (regenerate after edits) | `packages/cli/src/guide.ts`, `bun scripts/generate-cli-guide.ts` |

## Milestones

### M1. Preflight against a format spec (first, highest value)

**Goal:** `underleaf check <doc> --against <spec>` and the matching MCP action report every way a document breaks a named format, as diagnostics an agent can fix and re-run until clean.

**Owns:** `packages/contracts/src/` (new spec schema file), `packages/document-core/src/` (new `format-spec*.ts` files), the `check` command, the MCP read/check action, their tests, CLI guide text.

1. Define `FormatSpec` as a Zod schema in `packages/contracts`: `id`, `name`, `source` (URL and retrieval date, optional for generic specs), and rule groups. Rules for v1:
   - page: allowed sizes, margin minimums/exact values, column count
   - type: allowed body font ids, body font size range, line spacing
   - length: max pages, max words in abstract, max words overall
   - structure: required front-matter fields (title, authors, abstract, keywords), required headings (by text, case-insensitive), bibliography present, citation style id
   - integrity: no unresolved references or citations, no layout overflow, every figure and table has a caption
2. Implement a pure evaluator in `document-core`: `(document, spec, measured?) -> Diagnostic[]`, reusing the existing diagnostic shape and codes prefix `format-*`. Each diagnostic names the rule, the expected value, the actual value and the block id where one applies. Rules that need a rendered page count or overflow take the optional `measured` input; when it is absent, report them as `skipped`, never as passing.
3. Wire `--against <spec-id | path/to/spec.json>` into `check`, with rendering done by the existing print path to supply `measured`. Exit code non-zero when any error-level diagnostic exists. Add `--json`.
4. Add the same capability as an action on the existing MCP read tool (list specs, check against a spec). Stay under the token budget.
5. Ship three built-in specs that match the existing page templates and are explicitly generic (`generic-article`, `generic-conference-two-column`, `generic-thesis`), with no publisher name. Real publisher specs come later and need cited sources.
6. Tests: a contract test for the schema, unit tests for each rule (pass, fail, skipped), one CLI test.
7. Update `help-commands.ts`, the guide, regenerate `docs/underleaf-cli-guide.md`, and add a paragraph to `AGENTS.md`.

**Done when:** a document that violates a margin, the abstract word limit and has an unresolved reference gets three distinct `format-*`/integrity diagnostics, fixing them makes `check --against` exit 0, and the targeted tests pass.

### M2. Positioning in the product docs

**Goal:** `PRD.md` and `FEATURES.md` describe the product that exists on `v2` and the new position.

**Owns:** `PRD.md`, `FEATURES.md`. Nothing else.

1. Replace the positioning, one-liner, problem and audience sections with the submission-ready position above.
2. Remove claims that are false on `v2`: Typst, Typst WASM, "zero-server"/in-browser compile wording, Typst export, Typst source viewer. Describe the real pipeline from `AGENTS.md` (print HTML, Paged.js, Chromium).
3. Fix contradictions between the two files and with `src/components/pricing-section.tsx` by stating what the code does; where the code and docs disagree on a number, list it under open questions instead of picking one.
4. Add this plan's milestones to the PRD as the roadmap, and add "general-purpose collaborative doc editor" to out of scope.
5. Do not change prices, plans or any code.

**Done when:** neither file mentions Typst as a current feature, and every feature claimed can be found in the codebase.

### M3. Import from Claude Docs and chat exports

**Goal:** a Markdown or Word file exported from Claude Docs (or pasted from a chat) becomes a clean Underleaf document through the existing import review flow.

**Owns:** import adapters and their tests. **Depends on:** nothing, but run after M1 to avoid two writers in `packages/runtime-node`.

1. Build fixtures: a Markdown export and a `.docx` export with headings, tables, a code block, an image, inline and display math, and a numbered list.
2. Run them through the existing import and record what is lost. Fix the codec/import gaps (tables, math delimiters, nested lists first).
3. After import, suggest a page template and run M1's preflight so the user sees what is left to do.

### M4. LaTeX and clean Word source export

**Goal:** `render --format latex` produces compilable `.tex` plus a `.bib`, because journals ask for source.

**Owns:** new `packages/document-export/src/latex/`, the format enum in `runtime-node`. Start with the article template: sections, math, figures, tables, citations, cross-references, theorems. Anything unsupported becomes a visible comment in the output and a diagnostic, never silently dropped.

### M5. Hosted render API (needs an owner decision first)

Template plus JSON variables in, PDF out, priced per render, for teams building agents. This reverses the "no server-side rendering" non-goal in the PRD. **Do not start** until the owner confirms. First deliverable is a one-page design: endpoint, auth (existing agent tokens), where Chromium runs, cost per render.

### M6. Pricing (needs an owner decision first)

Per-document "submission pass" alongside the subscription; stop using DOCX export counts and block counts as the paywall. **Do not start** until the owner sets prices. Touches `src/components/pricing-section.tsx`, `functions/api/payments/`, usage limits.

## Order and parallelism

- M1 and M2 run now, in parallel (disjoint files).
- M3 then M4, one at a time, after M1 lands.
- M5 and M6 wait for the owner.

## Progress log

Agents append one line here when a milestone is finished or handed back incomplete.

- 2026-11-14: plan written; M1 and M2 started.
- 2026-11-15: M1 done: `underleaf check --against` (CLI, `--no-render`), MCP `document_check_against` + `format_specs`, `FormatSpec` schema, pure evaluator, three generic built-in specs, tests and docs. Not verified: published-spec rules (none added), per-block font overrides are not checked.
- 2026-11-15: M3 done: Markdown import now uses the shared Underleaf parser in `chatExport` mode (`\(..\)`/`\[..\]` math, prices kept as text, HTML comments dropped, front matter, title from first heading); DOCX import rebuilt as Mammoth HTML to shared HTML codec with nested lists, header rows, code, footnotes and Word equations (OMML to LaTeX); `import commit` returns `nextSteps` (presets apply, then `check --against`). Fixtures are synthetic. Not verified: a real Claude Docs export, rendering the imported fixtures to PDF, plain HTML import still flattens lists.
- 2026-11-15: M4 (LaTeX part) done: `render --format latex` (CLI and MCP) writes a zip with `main.tex`, `references.bib` and `figures/`; pure serializer in `packages/document-export/src/latex/`, BibTeX with natbib, article/two-column/report mapping, hostile-text and math-vetting tests; sample and an adversarial document compiled clean with latexmk (TeX Live 2026). Not done: clean Word source export, font/line-spacing mapping, publisher .bst styles, rowspan tables, SVG figures are PNG-converted only.
