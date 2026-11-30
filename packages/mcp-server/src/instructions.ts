/**
 * Sent to every MCP client on initialize, before any tool call, so an agent that has not loaded
 * the Underleaf skill still starts with the one-call workflow instead of exploring the catalog.
 * Keep it short: it is in context for the whole session. Detail lives in the guide resources.
 */
export function serverInstructions(projectRoot: string): string {
  return [
    "Underleaf documents (.underleaf) are edited only through these tools, never as files.",
    `Write a whole document in one call: underleaf_document create {scope: {kind: "local", rootPath: ${JSON.stringify(projectRoot)}}, fileName, markdown}. The markdown is Underleaf Markdown: YAML front matter (title, subtitle, author, date, abstract, keywords, number-sections: true, cover: true), # headings {#sec-id}, tables with "Table: caption {#tab-id}", $math$ and $$…$$ {#eq-id}, [@key] citations with a \`\`\`bibtex fence, bare @id cross-references, ::: {.callout|.theorem|.lemma|.proof|.columns} divs, and \`\`\`chart / \`\`\`plot / \`\`\`mermaid / \`\`\`drawing / \`\`\`entry fences (each takes {#fig-id} caption="…"). Full grammar: underleaf://guide/academic and underleaf://guide/visuals.`,
    "Every write validates, renders <name>.pdf beside the file, and returns diagnostics, pdf, pages and expectedRevision. ok: true with no error or warning diagnostics means done: do not call document_check, capabilities or underleaf_render after it.",
    "To edit: underleaf_read document_read {target: {kind: \"local\", path}, format: \"compact\"} once, then one underleaf_apply operations call {target, expectedRevision, operations: [...]} with replaceText {find, replace}, insertMarkdown {markdown, afterId}, replaceWithMarkdown {nodeIds, markdown}, setElementProperties {nodeId, properties} and updatePublishing {...}. The batch is all or nothing; an error names the failing operationIndex and how to fix it.",
  ].join("\n")
}
