import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { ACADEMIC_AUTHORING_PROFILE, DESIGN_RULES, UNDERLEAF_MARKDOWN_GRAMMAR, VISUAL_BLOCKS_GUIDE } from "@underleaf/document-core/authoring"
import { DRAWING_SHAPE_EXAMPLE } from "@underleaf/document-core/drawing-shapes"

/** Render the authoring profile as Markdown. Generated, so it can never drift from the code. */
export function academicGuide(): string {
  const { blocks, avoid, guidance } = ACADEMIC_AUTHORING_PROFILE
  return [
    "# Authoring guide",
    "",
    "## Write Markdown first",
    "Read with `underleaf_read` action `document_read` and `format: \"compact\"`; write with `underleaf_apply` operations `insertMarkdown {markdown, afterId?}` and `replaceWithMarkdown {nodeIds, markdown}`. Example:",
    "",
    "```markdown",
    "## Results {#sec-results}",
    "Accuracy rose (see @tab-main and [@smith2020, p. 4]), following the linear model.",
    "",
    "$$",
    "\\hat{y} = Wx + b",
    "$$ {#eq-linear}",
    "```",
    "",
    ...UNDERLEAF_MARKDOWN_GRAMMAR.map((line) => `- ${line}`),
    "",
    "## Blocks",
    "Use these blocks for reports, proposals, papers and resumes. Each has fixed rendering and static checks. Hand-built JSON (`insertNodes`) is for anything the Markdown cannot say.",
    "",
    ...blocks.map((block) => `- \`${block.type}\`: ${block.use}`),
    "",
    `Avoid (they don't print): ${avoid.map((type) => `\`${type}\``).join(", ")}.`,
    "",
    "## Design",
    ...DESIGN_RULES.map((line) => `- ${line.replace(/^Design( lint)?: /, "")}`),
    "",
    "## Rules",
    ...guidance.filter((line) => !line.startsWith("Design:")).map((line) => `- ${line}`),
    "",
    "Inspect one node's exact properties with `underleaf_read` action `node_schema`.",
  ].join("\n")
}

/** Charts, drawings, Mermaid and sizing. Generated, so it can never drift from the code. */
export function visualsGuide(): string {
  const { charts, plots, drawings, sizing, mermaid } = VISUAL_BLOCKS_GUIDE
  return [
    "# Charts, graphs, drawings and diagrams",
    "",
    "Write these as fences inside `insertMarkdown` / `replaceWithMarkdown`; `document_read` `format: \"compact\"` prints them back the same way. Each one is a numbered figure when it has a caption or is referenced with `@id`.",
    "",
    "## Charts",
    ...charts.map((line) => `- ${line}`),
    "",
    "```chart {#fig-revenue}",
    JSON.stringify({ chartType: "line", title: "Revenue", labels: ["Q1", "Q2", "Q3", "Q4"], datasets: [{ label: "2025", data: [12, 19, 15, 25] }, { label: "2026", data: [16, 22, 24, 31] }], yAxisLabel: "USD (m)", caption: "Quarterly revenue", width: "80%" }),
    "```",
    "",
    "## Graphs",
    ...plots.map((line) => `- ${line}`),
    "",
    "```plot {#fig-curves}",
    JSON.stringify({ functions: ["sin(x)", { expression: "x^2/10", label: "Parabola" }], xMin: -6.28, xMax: 6.28, caption: "Two curves" }),
    "```",
    "",
    "## Drawings",
    ...drawings.map((line) => `- ${line}`),
    "",
    "```drawing {#fig-arch}",
    JSON.stringify({ caption: "System overview", shapes: DRAWING_SHAPE_EXAMPLE }, null, 1).replace(/\n\s*/g, " "),
    "```",
    "",
    "## Mermaid",
    ...mermaid.map((line) => `- ${line}`),
    "",
    "## Sizing",
    ...sizing.map((line) => `- ${line}`),
  ].join("\n")
}

/** Operation guidance. The operation list is read from the live capability manifest. */
export function operationsGuide(runtime: UnderleafAgentRuntime): string {
  // The manifest is local, but a guide must never fail because discovery did.
  let operations: ReadonlyArray<{ id: string; description: string; destructive?: boolean }> = []
  let catalogNote = ""
  try {
    operations = runtime.discovery.capabilities().operations ?? []
  } catch {
    catalogNote = "The operation catalog is unavailable; use `underleaf_read` action `capabilities`."
  }
  return [
    "# Operations guide",
    "",
    "## Workflow",
    "0. Fastest path: `underleaf_document` action `create` with `fileName` and `markdown` (YAML front matter + body) writes a whole document in one call; then one `underleaf_apply` `operations` batch per round of changes, with `replaceText {find, replace}` quoting the Markdown you wrote. Pass the `expectedRevision` your last write returned; no read is needed for a document you wrote in this conversation. Each result's `edited` shows every changed block before and after.",
    "1. `underleaf_read` action `capabilities`, then `operation` or `node_schema` for exact shapes and examples.",
    "2. `underleaf_read` action `document_read` returns content plus `revision`; paginate with offset/limit. `format: \"compact\"` returns Underleaf Markdown with `{#id}` on every block (about 3x smaller than JSON).",
    "3. `underleaf_apply` action `operations` sends `{target, expectedRevision, operations:[{name,args}]}` atomically (all or nothing). `operationId` is optional and makes a retry safe. A failed batch lists every failed operation (`details.failures`) with the closest text, so one resend fixes all of them.",
    "   Prefer `insertMarkdown` / `replaceWithMarkdown` for prose, math, figures, tables and citations, and `replaceText {find, replace}` for small wording or number changes; grammar in `underleaf://guide/academic`.",
    "4. Check `diagnostics` in the result (or run `underleaf_read` action `document_check` any time, no render needed). Local writes re-render `<name>.pdf` by themselves; `underleaf_render` with `out` saves a render in one call.",
    "5. To meet a venue's format, run `underleaf_read` action `document_check_against` with a `spec` (an id from `format_specs`, or a spec object with page, type, length, structure and integrity rules). Every broken rule is an error diagnostic (`format-*`, or the usual reference and layout codes) naming the expected and actual value; fix them and run it again until `clean` is true. A rule that could not be measured is `format-rule-skipped` and listed in `skipped`: that is not a pass.",
    "",
    "## Targets",
    "A target is a local file: `{kind:'local',path}` (inside the project root).",
    "",
    "## Revision expectations (expectedRevision)",
    "Required. `{fileDigest}` from your last read or write (the document `revision` is accepted too); every read and write result carries one to pass as is.",
    "If someone else changed the file since that revision, the batch is applied only when it provably does what it did on your revision: it touches none of the blocks or settings they changed, and it gives identical blocks on the current file (`revision-merged` info). Otherwise nothing is written and STALE_REVISION names `details.conflictingBlocks` / `conflictingSettings` and carries the current `details.expectedRevision`: read and resend.",
    "",
    "## Retries",
    "`operationId` makes a mutation idempotent. After an uncertain acknowledgement, call `underleaf_read` action `receipt` with the same id instead of re-sending.",
    "",
    "## History and rollback",
    "Every write is saved as a version (`v<N>`) beside the file, with who made it and what changed. Pass `reason` in the operation envelope to label yours.",
    "- `underleaf_read` action `history_list` lists versions newest first; `history_read` and `history_diff` inspect one.",
    "- `underleaf_history` action `undo` rolls back the latest change (repeat, or pass `steps`, to go further back); `restore` returns to any version. A rollback is itself a new version, so nothing is lost.",
    "",
    "## Showing the person",
    "- Writes to a local file check the document and render `<name>.pdf` beside it before returning: `pdf` is its path and `renderError` a failed render. No separate check or render call is needed.",
    "- Every local write also returns `editorUrl`: the full editor for that file, served by this MCP server on localhost (usually http://127.0.0.1:4729/live/...). Give it to the person once, after your first write. They can read and edit there, the PDF pane updates with it, and each of your later writes appears in it before your write returns. The URL stays the same for the whole session, so never restart anything or hand out a new link. Do not run `underleaf open` or `underleaf preview` from a shell: that is for people at a terminal, not for you.",
    "- `underleaf_document` action `open` returns the same editor URL without writing. When the person edits there, your next write may get STALE_REVISION: read again and retry. `close_session` ends it.",
    "",
    "## Settings shortcuts",
    "`underleaf_apply` action `set_publishing` changes only the fields you pass (it wraps updatePublishing: frontMatter and coverPage merge field by field, null removes a field; `{coverPage: {enabled: true}}` adds a cover page built from the front matter); `set_variables` replaces all variables. The look is settings too, not a style to pick: `set_publishing` with `style` (accent, bodyFont, headingFont, typeScale, headingWeight, headingColor ink|accent, headingStyle plain|rule, spacing, tableStyle, corners, surface white|ivory|mist) and `fontSize`, `lineSpacing`, `margin`, `columns`. The document's name and the printed title (frontMatter.title) are kept in sync, so set either one. Read current values with `underleaf_read` actions `document_publishing` and `document_variables`.",
    "",
    `## Operation catalog (${operations.length})`,
    ...(catalogNote ? [catalogNote] : []),
    ...operations.map((operation) => `- \`${operation.id}\`${operation.destructive ? " (destructive)" : ""}: ${operation.description}`),
  ].join("\n")
}

export function registerGuideResources(server: McpServer, runtime: UnderleafAgentRuntime): void {
  server.registerResource("underleaf-guide-academic", "underleaf://guide/academic", {
    description: "Authoring profile: recommended blocks, design rules (no hand styling), cross-reference and citation rules.",
    mimeType: "text/markdown",
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: academicGuide() }] }))

  server.registerResource("underleaf-guide-visuals", "underleaf://guide/visuals", {
    description: "Charts (bar, line, area, scatter, pie, …), shape drawings, Mermaid diagrams and resizing.",
    mimeType: "text/markdown",
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: visualsGuide() }] }))

  server.registerResource("underleaf-guide-operations", "underleaf://guide/operations", {
    description: "How to read, edit and verify documents: targets, revisions, retries and the operation catalog.",
    mimeType: "text/markdown",
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: operationsGuide(runtime) }] }))
}
