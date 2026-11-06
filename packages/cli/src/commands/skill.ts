/** Installed by `underleaf connect claude` as ~/.claude/skills/underleaf/SKILL.md. Detail stays in the MCP guide resources. */
export const UNDERLEAF_SKILL = `---
name: underleaf
description: Write, edit, check and render Underleaf documents (.underleaf files and cloud documents) — papers, reports, theses, slides — through the Underleaf MCP tools. Use when the user mentions Underleaf, a .underleaf file, or asks to draft or typeset a document as a PDF.
---

# Underleaf

Underleaf documents are edited only through the \`underleaf_*\` MCP tools. Never edit a \`.underleaf\` file directly: it is validated JSON with stable node IDs and revision checks.

## Workflow

1. Find the document: \`underleaf_read\` \`document_list\` with \`scope: {kind: "local", rootPath}\` (the folder the server was started with) or \`{kind: "cloud", profile}\`. Create one with \`underleaf_document\` \`create\`.
2. Read before writing: \`underleaf_read\` \`document_read\` with \`format: "compact"\`. It returns Underleaf Markdown with \`{#id}\` on each block, plus the revision (\`fileDigest\` for local files, \`revision\`/\`serverVersion\` for cloud).
3. Write Markdown: \`underleaf_apply\` \`operations\` with \`insertMarkdown {markdown, afterId?}\` or \`replaceWithMarkdown {nodeIds, markdown}\`, passing the revision you just read and a fresh \`operationId\`. Re-read after each write; revisions change.
4. Check: \`underleaf_read\` \`document_check\` for broken references, citations and equations.
5. Render: \`underleaf_render\` to PDF, then \`underleaf_read\` \`job_wait\`.

## Underleaf Markdown

GFM plus \`$inline$\` and \`$$display$$\` math, \`![caption](url)\` figures, \`{#id}\` block IDs, \`[@key]\` citations, bare \`@id\` cross-references, a \`\`\`bibtex fence for the bibliography, \`\`\`chart / \`\`\`drawing / \`\`\`mermaid fences for figures, and a \`\`\`underleaf fence holding one JSON node for anything else.

Never hand-write TikZ, pgfplots or stroke points. Charts (bar, line, area, scatter, pie, donut, stacked) are a \`\`\`chart fence of JSON data; drawings are a \`\`\`drawing fence of shapes (rect, ellipse, arrow, line, curve, polygon, text) on a 100 × 75 grid. Resize any figure with setElementProperties \`{ width: "60%" }\`. Details: \`underleaf://guide/visuals\`.

## Before unusual work

- Read the MCP resources \`underleaf://guide/operations\` (targets, revisions, the operation catalog), \`underleaf://guide/academic\` (paper blocks: theorem, proof, abstract and so on) and \`underleaf://guide/visuals\` (charts, drawings, Mermaid, sizing).
- \`underleaf_read\` \`node_schema\` gives one node type's exact properties; \`template_list\`, \`presets\` and \`fonts\` list styling options.

## Errors

- \`FORBIDDEN\` "outside the configured project root": the local path is not under the server's \`--root\`. Ask the user to move the file or reconnect with \`underleaf connect claude --root <folder>\`.
- \`STALE_REVISION\` / \`CONFLICT\`: read again, then retry with the new revision and the same \`operationId\`.
- \`AUTH_REQUIRED\` on cloud targets: the user runs \`underleaf auth login\`.
`
