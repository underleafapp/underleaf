/** Installed by `underleaf connect claude` as ~/.claude/skills/underleaf/SKILL.md. Detail stays in the MCP guide resources. */
export const UNDERLEAF_SKILL = `---
name: underleaf
description: Write, edit, check and render Underleaf documents (.underleaf files) — papers, reports, theses, slides — through the Underleaf MCP tools. Use when the user mentions Underleaf, a .underleaf file, or asks to draft or typeset a document as a PDF.
---

# Underleaf

Underleaf documents are edited only through the \`underleaf_*\` MCP tools. Never edit a \`.underleaf\` file directly: it is validated JSON with stable node IDs and revision checks.

## Workflow

Every write checks the document and renders \`<name>.pdf\` beside it before it returns. A result with \`ok: true\`, no error or warning diagnostics (\`design-*\`, \`layout-*\`; \`design-style-dropped\` is already handled), a \`pdf\` path and the \`pages\` you expect means you are done: never call \`document_check\`, \`capabilities\` or \`underleaf_render\` after a write. Info diagnostics say what Underleaf fixed for you and need nothing.

1. Write the whole paper in one call: \`underleaf_document\` \`create\` with \`scope: {kind: "local", rootPath}\` (the folder the server was started with), \`fileName: "paper"\` and \`markdown\` holding the full paper, front matter included. The result has \`diagnostics\`, \`pdf\` (or \`renderError\`) and the \`expectedRevision\` for your next write.
2. Make every change in one \`underleaf_apply\` \`operations\` call: an array of operations, the latest \`expectedRevision\` verbatim and a fresh \`operationId\`. The batch applies all or nothing.
   - \`replaceText {find, replace}\` works like an Edit tool on the document: \`find\` is plain text or any Markdown that \`document_read\` compact shows (a table row, chart JSON, a \`:::\` block, the front matter's title or abstract). \`replace\` may hold Markdown (\`[@key]\`, \`@id\`, \`$math$\`, new paragraphs or \`:::\` blocks) and is parsed. It must match once, or pass \`all: true\`.
   - \`insertMarkdown {markdown, afterId}\` adds blocks after a block; \`replaceWithMarkdown {nodeIds, markdown}\` rewrites blocks. Keep a block's \`{#id}\` so references to it still resolve.
   - A new reference: \`insertMarkdown\` a \`\`\`bibtex fence holding only the new entry; it merges into the bibliography. Cite it in the same batch with \`replaceText\`.
   - \`setElementProperties {nodeId, properties}\` changes one field of a chart (\`labels\`, \`datasets\`), drawing (\`shapes\`) or figure (\`width\`). \`updatePublishing {headingNumbering: "1"}\` changes settings and keeps the rest.
   To edit a document you did not just write, read it once first: \`underleaf_read\` \`document_read\` with \`format: "compact"\` returns the whole document as the Markdown you would write, with its \`{#id}\`s and \`expectedRevision\`. Never guess IDs, and never open the \`.underleaf\` file itself.
3. If the result has error diagnostics or \`renderError\`, fix them with one more batch. \`underleaf_render\` is only for another format or a PDF somewhere else.

## Showing the person, and editing together

Every write to a local file returns \`editorUrl\` (usually \`http://127.0.0.1:4729/live/...\`): the full editor, hosted by the MCP server, with the PDF beside it. After your first write, give the person that link once. They can edit there while you work, and each of your writes shows up in it before your call returns. The link stays the same for the whole session: never restart anything or give out a new one. Never run \`underleaf open\` or \`underleaf preview\` from a shell, and never build the editor from a source checkout. If you need the link without writing, call \`underleaf_document\` \`open\`. If the person edited since you read, a write returns \`STALE_REVISION\`: read again and retry.

To change the title, abstract, authors or keywords, use \`underleaf_apply\` \`set_publishing\` with only the fields that change, e.g. \`{frontMatter: {title: "New title"}}\`: the rest is kept, and the document's name follows the title.

## Underleaf Markdown

Start with pandoc-style YAML front matter (\`---\` / \`title:\` / \`subtitle:\` / \`author:\` list of \`{name, affiliation, email}\` / \`date:\` / \`abstract: |\` / \`keywords:\` / \`number-sections: true\` / \`---\`) for the title block and numbered headings. A cover page is \`cover: true\` there, or a map: \`cover:\` / \`  organization: Acme\` (also \`subject\`, \`variant: centered|minimal|academic\`, \`lines\`); a table of contents is a \`\`\`underleaf\` fence of \`{"type":"toc","children":[{"text":""}]}\` (it prints its own title: no heading before it). Then GFM plus \`$inline$\` and \`$$display$$ {#eq-id}\` math, \`# Heading {#sec-id}\`, \`Table: caption {#tab-id}\` before a table, \`![caption](image.png)\` image files, \`{#id}\` block IDs, \`[@key]\` citations, bare \`@id\` cross-references (write "see @fig-arch", not "Figure @fig-arch": the reference prints "Figure 1" itself), \`::: {.theorem #thm-id title="Name"}\` … \`:::\` for theorem, lemma, definition, corollary and proof, a \`\`\`bibtex fence for the bibliography, \`\`\`chart / \`\`\`drawing / \`\`\`mermaid fences for figures, and a \`\`\`underleaf fence holding one JSON node for anything else.

Never hand-write TikZ, pgfplots or stroke points. Figures are fences whose info string names them:

- Chart: \`\`\`chart {#fig-acc}\` then JSON \`{"chartType": "bar", "labels": ["A", "B"], "datasets": [{"label": "Accuracy", "data": [71.2, 66.8]}], "yAxisLabel": "%", "caption": "Accuracy by model."}\`. chartType: bar, horizontalBar, stackedBar, line, area, scatter, pie, donut (pie/donut use the first dataset).
- Diagram: \`\`\`mermaid {#fig-arch} caption="RSA architecture."\` then \`flowchart LR\` source; layout is automatic. Every figure fence (chart, plot, drawing, mermaid) takes \`caption="…"\` and \`width="60%"\` after its ID. Use a \`\`\`drawing\` fence of shapes on a 100 × 75 grid only when you need free placement.
- Theorem-like: \`::: {.lemma #lem-rows}\` … \`:::\`; proofs are \`::: {.proof}\` … \`:::\`. Callouts: \`::: {.callout variant="tip" title="Key takeaway"}\` … \`:::\`. Columns: \`::: {.columns}\` of \`::: {.column width="50%"}\` divs. Headline numbers, timelines, memos: an \`\`\`entry\` fence (\`{"kind": "stats", "figures": [{"value": "8", "label": "experts"}]}\`, \`{"kind": "timeline", "milestones": [{"date": "Q1", "event": "Ship"}]}\`). Footnotes: \`text[^1]\` and \`[^1]: note\`. Refer to any of these, sections, equations and tables with \`@id\`.

Resize any figure with setElementProperties \`{ width: "60%" }\`. This covers papers; read \`underleaf://guide/visuals\` only for unusual figures.

## Look and design

You write structure; the document theme sets the look. Never hand-style: colors, fonts, font sizes, line spacing, chart hex colors and Mermaid themes are dropped from your writes (\`design-style-dropped\`). Never add blank paragraphs or repeated breaks as spacers (they are collapsed). To change the look, apply a style (\`apply_preset\` with a style id from \`presets\`) or change its accent or fonts with \`updatePublishing\` \`style\`. Writes report \`design-*\` warnings on the blocks you touched (skipped heading levels, empty sections, walls of text, all-bold or all-caps paragraphs, literal HTML, stacked callouts, overloaded charts or tables): fix them in the same follow-up batch as anything else before you finish.

## Before unusual work

- For anything the sections above do not cover, read the MCP resources \`underleaf://guide/operations\` (targets, revisions, the operation catalog), \`underleaf://guide/academic\` (paper blocks: theorem, proof, abstract and so on) and \`underleaf://guide/visuals\` (charts, drawings, Mermaid, sizing).
- \`underleaf_read\` \`node_schema\` gives one node type's exact properties; \`template_list\`, \`presets\` and \`fonts\` list styling options.

## Errors

- \`FORBIDDEN\` "outside the configured project root": the local path is not under the server's \`--root\`. Ask the user to move the file or reconnect with \`underleaf connect claude --root <folder>\`.
- \`STALE_REVISION\` / \`CONFLICT\`: the error details carry the current \`expectedRevision\`; rebuild the change against it with a new \`operationId\` (read again first if someone else may have edited).
`
