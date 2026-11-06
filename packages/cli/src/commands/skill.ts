/** Installed by `underleaf connect claude` as ~/.claude/skills/underleaf/SKILL.md. Detail stays in the MCP guide resources. */
export const UNDERLEAF_SKILL = `---
name: underleaf
description: Write, edit, check and render Underleaf documents (.underleaf files and cloud documents) — papers, reports, theses, slides — through the Underleaf MCP tools. Use when the user mentions Underleaf, a .underleaf file, or asks to draft or typeset a document as a PDF.
---

# Underleaf

Underleaf documents are edited only through the \`underleaf_*\` MCP tools. Never edit a \`.underleaf\` file directly: it is validated JSON with stable node IDs and revision checks.

## Workflow

1. Write the whole paper in one call: \`underleaf_document\` \`create\` with \`scope: {kind: "local", rootPath}\` (the folder the server was started with), \`fileName: "paper"\` and \`markdown\` holding the full paper, front matter included. The result has \`diagnostics\`, the \`expectedRevision\` for your next write, and \`preview.path\`: every write re-renders \`paper.pdf\` beside \`paper.underleaf\`, so you never compile.
2. Fix what the diagnostics name with small edits, passing the latest \`expectedRevision\` verbatim and a fresh \`operationId\` (\`underleaf_apply\` \`operations\`):
   - \`replaceText {find, replace}\` works like an Edit tool on the document: \`find\` is plain text or any Markdown that \`document_read\` compact shows (a table row, chart JSON, a \`:::\` block, a bibtex entry), plus the title and abstract. It must match once, or pass \`all: true\`.
   - \`replaceWithMarkdown {nodeIds, markdown}\` rewrites blocks; \`insertMarkdown {markdown, afterId}\` adds them. Reuse a block's \`{#id}\` to keep references to it.
   - \`setElementProperties {nodeId, properties}\` changes one field of a chart (\`labels\`, \`datasets\`), drawing (\`shapes\`) or figure (\`width\`).
   - \`updatePublishing {headingNumbering: "1", frontMatter: {abstract}}\` changes some settings and keeps the rest (\`setPublishing\` replaces them all).
   Get block IDs from \`underleaf_read\` \`document_read\` with \`format: "compact"\` (the whole paper in one call); never guess them.
3. Check: \`underleaf_read\` \`document_check\`. For a PDF somewhere else, \`underleaf_render\` with \`format: "pdf", out: "path.pdf"\` waits and saves it in one call.

## Underleaf Markdown

Start with pandoc-style YAML front matter (\`---\` / \`title:\` / \`author:\` list of \`{name, affiliation, email}\` / \`abstract: |\` / \`keywords:\` / \`number-sections: true\` / \`---\`) for the title block and numbered headings. Then GFM plus \`$inline$\` and \`$$display$$ {#eq-id}\` math, \`# Heading {#sec-id}\`, \`Table: caption {#tab-id}\` before a table, \`![caption](url)\` figures, \`{#id}\` block IDs, \`[@key]\` citations, bare \`@id\` cross-references (write "see @fig-arch", not "Figure @fig-arch": the reference prints "Figure 1" itself), \`::: {.theorem #thm-id title="Name"}\` … \`:::\` for theorem, lemma, definition, corollary and proof, a \`\`\`bibtex fence for the bibliography, \`\`\`chart / \`\`\`drawing / \`\`\`mermaid fences for figures, and a \`\`\`underleaf fence holding one JSON node for anything else.

Never hand-write TikZ, pgfplots or stroke points. Figures are fences whose info string names them:

- Chart: \`\`\`chart {#fig-acc}\` then JSON \`{"chartType": "bar", "labels": ["A", "B"], "datasets": [{"label": "Accuracy", "data": [71.2, 66.8]}], "yAxisLabel": "%", "caption": "Accuracy by model."}\`. chartType: bar, horizontalBar, stackedBar, line, area, scatter, pie, donut (pie/donut use the first dataset).
- Diagram: \`\`\`mermaid {#fig-arch} caption="RSA architecture."\` then \`flowchart LR\` source; layout is automatic. Use a \`\`\`drawing\` fence of shapes on a 100 × 75 grid only when you need free placement.
- Theorem-like: \`::: {.lemma #lem-rows}\` … \`:::\`; proofs are \`::: {.proof}\` … \`:::\`. Refer to any of these, sections, equations and tables with \`@id\`.

Resize any figure with setElementProperties \`{ width: "60%" }\`. This covers papers; read \`underleaf://guide/visuals\` only for unusual figures.

## Before unusual work

- For anything the sections above do not cover, read the MCP resources \`underleaf://guide/operations\` (targets, revisions, the operation catalog), \`underleaf://guide/academic\` (paper blocks: theorem, proof, abstract and so on) and \`underleaf://guide/visuals\` (charts, drawings, Mermaid, sizing).
- \`underleaf_read\` \`node_schema\` gives one node type's exact properties; \`template_list\`, \`presets\` and \`fonts\` list styling options.

## Errors

- \`FORBIDDEN\` "outside the configured project root": the local path is not under the server's \`--root\`. Ask the user to move the file or reconnect with \`underleaf connect claude --root <folder>\`.
- \`STALE_REVISION\` / \`CONFLICT\`: the error details carry the current \`expectedRevision\`; rebuild the change against it with a new \`operationId\` (read again first if someone else may have edited).
- \`AUTH_REQUIRED\` on cloud targets: the user runs \`underleaf auth login\`.
`
