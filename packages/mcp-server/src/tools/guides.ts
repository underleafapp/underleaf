import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { ACADEMIC_AUTHORING_PROFILE, UNDERLEAF_MARKDOWN_GRAMMAR } from "@underleaf/document-core/authoring"

/** Render the academic authoring profile as Markdown. Generated, so it can never drift from the code. */
export function academicGuide(): string {
  const { blocks, avoid, guidance } = ACADEMIC_AUTHORING_PROFILE
  return [
    "# Academic authoring guide",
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
    "Use these blocks for papers. Each has fixed rendering and static checks. Hand-built JSON (`insertNodes`) is for anything the Markdown cannot say.",
    "",
    ...blocks.map((block) => `- \`${block.type}\`: ${block.use}`),
    "",
    `Avoid in papers: ${avoid.map((type) => `\`${type}\``).join(", ")}.`,
    "",
    "## Rules",
    ...guidance.map((line) => `- ${line}`),
    "",
    "Inspect one node's exact properties with `underleaf_read` action `node_schema`.",
  ].join("\n")
}

/** Operation guidance. The operation list is read from the live capability manifest. */
export function operationsGuide(runtime: UnderleafAgentRuntime): string {
  // The manifest is local and needs no sign-in, but a guide must never fail because discovery did.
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
    "1. `underleaf_read` action `capabilities`, then `operation` or `node_schema` for exact shapes and examples.",
    "2. `underleaf_read` action `document_read` returns content plus `revision`; paginate with offset/limit. `format: \"compact\"` returns Underleaf Markdown with `{#id}` on every block (about 3x smaller than JSON).",
    "3. `underleaf_apply` action `operations` sends `{apiVersion:1, operationId, target, expectedRevision, operations:[{name,args}]}` atomically (all or nothing).",
    "   Prefer `insertMarkdown` / `replaceWithMarkdown` for prose, math, figures, tables and citations; grammar in `underleaf://guide/academic`.",
    "4. Check `diagnostics` in the result (or run `underleaf_read` action `document_check` any time, no render needed), then `underleaf_render` and `underleaf_read` actions `job_status`/`job_wait` to verify layout.",
    "",
    "## Targets",
    "- cloud: `{kind:'cloud',profile,documentId}`",
    "- local: `{kind:'local',path}` (inside the project root)",
    "- live: `{kind:'live',connectionId,documentId}` (open browser editor)",
    "",
    "## Revision expectations (expectedRevision)",
    "- cloud: `{revision, serverVersion}` from the last read; no fileDigest.",
    "- local: `{fileDigest}` only.",
    "- live: `{revision}` only.",
    "A conflict error means the document changed; read again and rebuild the batch.",
    "",
    "## Retries",
    "`operationId` makes a mutation idempotent. After an uncertain acknowledgement, call `underleaf_read` action `receipt` with the same id instead of re-sending.",
    "",
    "## Settings shortcuts",
    "`underleaf_apply` actions `set_publishing`, `set_variables` and `apply_preset` wrap the setPublishing, setVariables and preset operations. Read current values with `underleaf_read` actions `document_publishing` and `document_variables`.",
    "",
    `## Operation catalog (${operations.length})`,
    ...(catalogNote ? [catalogNote] : []),
    ...operations.map((operation) => `- \`${operation.id}\`${operation.destructive ? " (destructive)" : ""}: ${operation.description}`),
  ].join("\n")
}

export function registerGuideResources(server: McpServer, runtime: UnderleafAgentRuntime): void {
  server.registerResource("underleaf-guide-academic", "underleaf://guide/academic", {
    description: "Academic authoring profile: recommended blocks, cross-reference and citation rules.",
    mimeType: "text/markdown",
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: academicGuide() }] }))

  server.registerResource("underleaf-guide-operations", "underleaf://guide/operations", {
    description: "How to read, edit and verify documents: targets, revisions, retries and the operation catalog.",
    mimeType: "text/markdown",
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: operationsGuide(runtime) }] }))
}
