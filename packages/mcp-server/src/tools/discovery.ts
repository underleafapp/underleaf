import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { DOCUMENT_TARGET_KIND_SCHEMA } from "@underleaf/contracts/agent/targets"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { z } from "zod"
import { action, registerActionTool } from "./action-tool"
import { actorForMcp } from "./common"
import { PROFILE } from "./shared"

const NONE = z.object({}).strict()

export function registerDiscoveryTools(server: McpServer, runtime: UnderleafAgentRuntime): void {
  const context = { runtime, actor: actorForMcp(runtime) }
  registerActionTool(server, context, "underleaf_describe",
    "Discover what Underleaf supports: capabilities, operation and node schemas, fonts, formats, publishing presets. Start here; guides: underleaf://guide/operations, underleaf://guide/academic, underleaf://guide/visuals.", {
      capabilities: action({
        schema: z.object({ targetKind: DOCUMENT_TARGET_KIND_SCHEMA.optional() }).strict(),
        readOnly: true,
        run: ({ targetKind }, { runtime: service }) => service.discovery.capabilities(targetKind ? { targetKinds: [targetKind] } : undefined),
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

  registerActionTool(server, context, "underleaf_account",
    "Read a signed-in profile's plan and bounded usage (needs the account:read grant).", {
      overview: action({
        schema: z.object({ profile: PROFILE }).strict(),
        readOnly: true,
        run: ({ profile }, { runtime: service }, signal) => service.account.overview({ profile }, signal),
      }),
    })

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
