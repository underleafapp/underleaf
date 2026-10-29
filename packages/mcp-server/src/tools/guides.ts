import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { ACADEMIC_AUTHORING_PROFILE } from "@underleaf/document-core/authoring"

/** Render the academic authoring profile as Markdown. Generated, so it can never drift from the code. */
export function academicGuide(): string {
  const { blocks, avoid, guidance } = ACADEMIC_AUTHORING_PROFILE
  return [
    "# Academic authoring guide",
    "",
    "Use these blocks for papers. Each has fixed rendering and static checks.",
    "",
    ...blocks.map((block) => `- \`${block.type}\`: ${block.use}`),
    "",
    `Avoid in papers: ${avoid.map((type) => `\`${type}\``).join(", ")}.`,
    "",
    "## Rules",
    ...guidance.map((line) => `- ${line}`),
    "",
    "Inspect one node's exact properties with `underleaf_describe` action `node_schema`.",
  ].join("\n")
}

/** Operation guidance. The operation list is read from the live capability manifest. */
export function operationsGuide(runtime: UnderleafAgentRuntime): string {
  const manifest = runtime.discovery.capabilities()
  const operations = manifest.operations ?? []
  return [
    "# Operations guide",
    "",
    "## Workflow",
    "1. `underleaf_describe` action `capabilities`, then `operation` or `node_schema` for exact shapes and examples.",
    "2. `underleaf_document` action `read` returns content plus `revision`; paginate with offset/limit.",
    "3. `underleaf_apply` action `operations` sends `{apiVersion:1, operationId, target, expectedRevision, operations:[{name,args}]}` atomically (all or nothing).",
    "4. Check `diagnostics` in the result, then `underleaf_render` and `underleaf_job` to verify layout.",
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
    "`operationId` makes a mutation idempotent. After an uncertain acknowledgement, call `underleaf_apply` action `receipt` with the same id instead of re-sending.",
    "",
    "## Settings shortcuts",
    "`underleaf_apply` actions `set_publishing`, `set_variables` and `apply_preset` wrap the setPublishing, setVariables and preset operations. Read current values with `underleaf_document` actions `publishing` and `variables`.",
    "",
    `## Operation catalog (${operations.length})`,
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
