---
name: underleaf
description: Write, edit, check and render Underleaf documents (.underleaf files) — papers, reports, theses, resumes — through the Underleaf MCP tools. Use when the user mentions Underleaf, a .underleaf file, or asks to draft or typeset a document as a PDF.
---

# Underleaf

Edit `.underleaf` files only through the `underleaf_*` MCP tools, never as files.

## Two calls: write, then edit

Every write validates the document, renders `<name>.pdf` beside it and returns `diagnostics`, `pdf` and `pages`. `ok: true` with no error or warning diagnostics means done: never call `document_check`, `capabilities` or `underleaf_render` after a write. Info diagnostics say what Underleaf fixed for you.

1. **Write** the whole document in one call: `underleaf_document` `create` with `scope: {kind: "local", rootPath}`, `fileName: "paper"` and `markdown` holding all of it, front matter included.
2. **Edit** with one `underleaf_apply` `operations` call holding every change: `{target: {kind: "local", path}, expectedRevision, operations: [...]}`, with the `expectedRevision` your last write returned, verbatim. For a document you wrote in this conversation you need no read: `replaceText` finds the Markdown you wrote. Read once (`underleaf_read` `document_read`, `format: "compact"`) a document you have not seen, or after `STALE_REVISION`.
   - `replaceText {find, replace}` is an Edit tool over the document's Markdown: plain text, a table row, chart or plot JSON, a Mermaid line, a list item, a `:::` block or a front-matter line (`subtitle: Q3 2026`). `find` must match exactly once (or pass `all: true`); letter case and wording must be exact. `replace` is parsed as Markdown, so it can add list items, rows, paragraphs, `[@key]` and `@id`. Operations run in order: make each change to a sentence in one `replaceText`.
   - `insertMarkdown {markdown, afterId}` adds blocks after a block `{#id}` you know; `replaceWithMarkdown {nodeIds, markdown}` rewrites blocks. A new reference: `insertMarkdown` a ```bibtex fence with only the new entry (it merges) and cite it with `replaceText` in the same batch.
   - `updatePublishing {...}` changes settings and keeps the rest; `frontMatter` merges field by field.
3. The batch is all or nothing. A failure lists every failed operation with the closest text: fix those and resend the batch once. A success returns `edited`: every block it changed, before and after, and any front-matter or setting change. Check it says what you meant. If the person edited the file meanwhile, your batch still lands when it touches none of their changes; otherwise you get `STALE_REVISION` naming the blocks: read and resend.

Give the person the `editorUrl` from your first write once: the live editor, where they can edit while you work. Never run `underleaf open` from a shell.

## Underleaf Markdown

YAML front matter: `title`, `subtitle`, `author` (list of `{name, affiliation, email}`), `date`, `abstract`, `keywords`, `number-sections: true`, `cover: true` (or a map: `organization`, `subject`, `variant: centered|minimal|academic`, `lines`), and `max-pages: 1` for anything that must fit a page count: every write then tightens margins, spacing and type to fit, and warns only if the text is still too long. A resume or letter starts with `# Name` and has no title or author in its front matter (only `max-pages: 1`); the title block is for papers and reports.

Then GFM plus `$inline$` and `$$display$$ {#eq-id}` math, `# Heading {#sec-id}`, `Table: caption {#tab-id}` before a table, `![caption](image.png)`, `[@key]` citations with a ```bibtex fence, footnotes `text[^1]` / `[^1]: note`, and bare `@id` cross-references (write "see @fig-arch", not "Figure @fig-arch": it prints "Figure 1"). A table of contents is a ```underleaf fence of `{"type":"toc","children":[{"text":""}]}` (no heading before it).

Figures are fences; each takes `{#fig-id} caption="…" width="60%"`:
- ```chart: `{"chartType": "bar", "labels": ["A", "B"], "datasets": [{"label": "Accuracy", "data": [71.2, 66.8]}], "yAxisLabel": "%"}`; chartType bar, horizontalBar, stackedBar, line, area, scatter, pie, donut.
- ```plot: `{"functions": [{"expression": "x^2", "label": "f"}], "xMin": 0, "xMax": 4}`.
- ```mermaid: `flowchart LR` source; layout is automatic. Use a ```drawing fence (shapes on a 100 × 75 grid) only for free placement. Never hand-write TikZ.
- ```terminal: the raw text of what a command printed, ANSI colors kept (`$ ` lines are commands, the rest is output); attributes `title="zsh"`, `theme="light"`, `chrome="plain"`. Use it for program output instead of a fake image, and only with real output: when the `underleaf_run` tool is available, run the command with it and paste what it printed.

When asked to make a document "visual", pick the block that fits each piece of content: numbers to compare or track are a `chart`, a function is a `plot`, a process, hierarchy, tree, graph or sequence is `mermaid`, key figures or milestones are an `entry`, structured facts are a table, a photo or screenshot is an image. Reach for `drawing` last, only for a custom layout none of these can express. Keep node labels short (a few words, no arrows, comparisons or code like lo=0 inside a label) and put detail in the caption or the text; a diagram should stay well under a page tall.

## Replying

Before you answer, check your work: run `document_check` and fix every error, read back what you wrote, and make sure every drawing, diagram and chart really draws something. If a tool call failed or part of the request is unfinished, retry or say plainly what is missing; never call it done.

Answer in two to five short plain sentences: what changed, section by section, naming sections by heading and the document by its title. Never mention block or figure ids (`#fig-…`), file names or paths, tool names, `diagnostics` or other internal fields, raw LaTeX or JSON.
- ```entry: `{"kind": "stats", "figures": [{"value": "8", "label": "experts"}]}` or `{"kind": "timeline", "milestones": [{"date": "Q1", "event": "Ship"}]}`.

Divs: `::: {.theorem #thm-id title="Name"}` … `:::` (also lemma, definition, corollary, proof), `::: {.callout variant="tip" title="Key takeaway"}`, `::: {.columns}` of `::: {.column width="50%"}`.

## Look

You write structure; the theme sets the look. Colors, fonts, sizes and chart colors you add are dropped (`design-style-dropped`). No blank paragraphs as spacers. To change the look: `updatePublishing` with `style` (accent, bodyFont, headingFont, headingColor, headingStyle, tableStyle, spacing, corners, surface) and `fontSize` / `lineSpacing`. There are no styles to apply. Fix `design-*` warnings in your next batch.

This covers every block of a paper, report or resume: write straight away, without reading guides or capabilities first. Every error names its fix; only if one does not, read `underleaf://guide/visuals`, `underleaf://guide/academic` or `underleaf://guide/operations`.
