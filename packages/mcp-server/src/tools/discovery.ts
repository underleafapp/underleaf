import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { DOCUMENT_TARGET_KIND_SCHEMA } from "@underleaf/contracts/agent/targets"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { z } from "zod"
import { randomUUID } from "node:crypto"
import { applyPublishingPreset } from "@underleaf/application-core/presets"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA } from "@underleaf/contracts/agent/targets"
import { actorForMcp, registerMcpTool, type McpToolContext } from "./common"

export function registerDiscoveryTools(server: McpServer, runtime: UnderleafAgentRuntime): void {
  const context = { runtime, actor: actorForMcp(runtime) }
  registerMcpTool(server, context, "underleaf_capabilities", "List the active Underleaf capabilities, target modes, limits, and operation examples.", z.object({
    targetKind: DOCUMENT_TARGET_KIND_SCHEMA.optional(),
  }).strict(), ({ targetKind }, { runtime: service }) => service.discovery.capabilities(
    targetKind ? { targetKinds: [targetKind] } : undefined,
  ), { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_operation", "Inspect one registered native document operation and its validated input schema metadata.", z.object({
    operationId: z.string().trim().min(1).max(128),
  }).strict(), ({ operationId }, { runtime: service }) => {
    const operation = service.discovery.operation(operationId)
    return operation ?? { available: false, operationId }
  }, { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_node_schema", "Inspect a currently supported Plate node type and its native properties.", z.object({
    nodeType: z.string().trim().min(1).max(128),
  }).strict(), ({ nodeType }, { runtime: service }) => {
    const schema = service.discovery.nodeSchema(nodeType)
    return schema ?? { available: false, nodeType }
  }, { readOnlyHint: true, openWorldHint: false })

  registerCatalog(server, context, "underleaf_fonts", "List the font families currently available to Underleaf documents.", (service) => service.discovery.fonts())
  registerCatalog(server, context, "underleaf_presets", "List available publishing presets.", (service) => service.discovery.presets())
  registerMcpTool(server, context, "underleaf_preset_apply", "Apply a shared publishing preset as a native revision-checked document operation.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    presetId: z.enum(["compact", "normal", "wide"]),
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ target, presetId, expectedRevision, operationId }, { runtime: service, actor }, signal) => applyPublishingPreset(service.operations, {
    target, presetId, expectedRevision, operationId: operationId ?? randomUUID(),
  }, actor, signal), { readOnlyHint: false, openWorldHint: false })
  registerMcpTool(server, context, "underleaf_account_overview", "Read the signed-in profile's plan, bounded AI usage, and settings links using the account:read grant scope.", z.object({
    profile: z.string().trim().min(1).max(64),
  }).strict(), ({ profile }, { runtime: service }, signal) => service.account.overview({ profile }, signal), { readOnlyHint: true, openWorldHint: false })
  registerCatalog(server, context, "underleaf_formats", "List supported import and export formats.", (service) => service.discovery.formats())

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

function registerCatalog(
  server: McpServer,
  context: McpToolContext,
  name: string,
  description: string,
  read: (runtime: UnderleafAgentRuntime) => Promise<unknown>,
): void {
  registerMcpTool(server, context, name, description, z.object({}).strict(), (_input, { runtime: service }) => read(service), {
    readOnlyHint: true,
    openWorldHint: false,
  })
}
