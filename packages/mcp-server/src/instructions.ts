/**
 * Sent to every MCP client on initialize, before any tool call, so an agent that has not loaded
 * the Underleaf skill still starts with the one-call workflow instead of exploring the catalog.
 * Keep it short: it is in context for the whole session. Detail lives in the guide resources.
 */
export function serverInstructions(projectRoot: string): string {
  return [
    "Underleaf documents (.underleaf) are edited only through these tools, never as files.",
    `Write a whole document in one call: underleaf_document create {scope: {kind: "local", rootPath: ${JSON.stringify(projectRoot)}}, fileName, markdown}. The markdown is Underleaf Markdown: YAML front matter (title, subtitle, author, date, abstract, keywords, number-sections: true, cover: true, max-pages: 1 to keep it to one page), # headings {#sec-id}, tables with "Table: caption {#tab-id}", $math$ and $$…$$ {#eq-id}, [@key] citations with a \`\`\`bibtex fence, bare @id cross-references, ::: {.callout|.theorem|.lemma|.proof|.columns} divs, and \`\`\`chart / \`\`\`plot / \`\`\`mermaid / \`\`\`drawing / \`\`\`entry fences (figures take {#fig-id} caption="…"). Full grammar: underleaf://guide/academic and underleaf://guide/visuals.`,
    "Every write validates, renders <name>.pdf beside the file, and returns diagnostics, pdf and pages. ok: true with no error or warning diagnostics means done: do not call document_check, capabilities or underleaf_render after it.",
    "To edit, send every change in one underleaf_apply operations call {target: {kind: \"local\", path}, expectedRevision, operations: [...]}, with the expectedRevision your last write returned: replaceText {find, replace} finds the exact Markdown you wrote or read (front-matter lines, table rows, fence JSON, list items) and parses the replacement; also insertMarkdown {markdown, afterId}, replaceWithMarkdown {nodeIds, markdown}, updatePublishing {...}. A document you wrote in this conversation needs no read; read (underleaf_read document_read, format: \"compact\") a document you have not seen, or after STALE_REVISION. The batch is all or nothing; an error lists every failed operation: fix them and resend once. A success returns edited: each changed block before and after; check it.",
  ].join("\n")
}
