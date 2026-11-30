import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { DOCUMENT_TARGET_KIND_SCHEMA } from "@underleaf/contracts/agent/targets"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { z } from "zod"
import { action, registerActionTool } from "./action-tool"
import { actorForMcp } from "./common"

const NONE = z.object({}).strict()

type Manifest = ReturnType<UnderleafAgentRuntime["discovery"]["capabilities"]>

/**
 * The manifest without each operation's JSON Schema and example (those were ~75 KB, most of a
 * small model's context): ids, one-line descriptions and limits. `operation` returns one in full.
 */
export function capabilitySummary(manifest: Manifest) {
  const { operations, authoring: _authoring, ...rest } = manifest
  void _authoring
  return {
    ...rest,
    operations: operations.map((operation) => ({ id: operation.id, description: operation.description, ...(operation.destructive ? { destructive: true } : {}) })),
    next: "Write with insertMarkdown / replaceWithMarkdown / replaceText (underleaf://guide/academic lists every block). For one operation's exact input schema and example: underleaf_read action operation {operationId}.",
  }
}

export function registerDiscoveryTools(server: McpServer, runtime: UnderleafAgentRuntime): void {
  const context = { runtime, actor: actorForMcp(runtime) }
  registerActionTool(server, context, "underleaf_describe",
    "Discover what Underleaf supports: capabilities, operation and node schemas, fonts, formats, publishing presets. To write, you need none of these: the guides underleaf://guide/academic (every block) and underleaf://guide/visuals (figures) cover authoring.", {
      capabilities: action({
        schema: z.object({ targetKind: DOCUMENT_TARGET_KIND_SCHEMA.optional() }).strict(),
        readOnly: true,
        note: "operation ids and limits; schemas come from operation",
        run: ({ targetKind }, { runtime: service }) => capabilitySummary(service.discovery.capabilities(targetKind ? { targetKinds: [targetKind] } : undefined)),
      }),
      operation: action({
        schema: z.object({ operationId: z.string().trim().min(1).max(128) }).strict(),
        readOnly: true,
        note: "one native operation's metadata and example",
        run: ({ operationId }, { runtime: service }) => service.discovery.operation(operationId) ?? { available: false, operationId },
      }),
      node_schema: action({
        schema: z.object({ nodeType: z.string().trim().min(1).max(128) }).strict(),
        readOnly: true,
        run: ({ nodeType }, { runtime: service }) => service.discovery.nodeSchema(nodeType) ?? { available: false, nodeType },
      }),
      format_specs: action({ schema: NONE, readOnly: true, note: "built-in format specs for document_check_against", run: (_input, { runtime: service }) => service.documents.formatSpecs() }),
      fonts: action({ schema: NONE, readOnly: true, run: (_input, { runtime: service }) => service.discovery.fonts() }),
      formats: action({ schema: NONE, readOnly: true, run: (_input, { runtime: service }) => service.discovery.formats() }),
      presets: action({ schema: NONE, readOnly: true, run: (_input, { runtime: service }) => service.discovery.presets() }),
    }, { readPrefix: "" })

  server.registerResource("underleaf-capabilities", "underleaf://capabilities", {
    description: "Bounded manifest of the active Underleaf document capabilities and limits.",
    mimeType: "application/json",
  }, async (uri) => ({
    contents: [{
      uri: uri.href,
      mimeType: "application/json",
      text: JSON.stringify(runtime.discovery.capabilities()),
    }],
  }))
}
