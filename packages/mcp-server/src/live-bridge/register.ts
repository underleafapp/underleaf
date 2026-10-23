import { z } from "zod"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { actorForMcp, getRegisteredMcpToolNames, registerMcpTool } from "../tools/common"
import {
  createAgentBridgeRelay,
  MANAGEMENT_TOOL_NAMES,
  parseAllowedOrigins,
  type AgentBridgeRelayOptions,
  type AgentBridgeRelay,
  type BrowserToolDefinition,
} from "./relay.mjs"
import { createArtifactResultStore, disposeArtifactResultStore, storeArtifactResult } from "./artifact-store.mjs"

export type LiveBridgeOptions = Omit<AgentBridgeRelayOptions, "onToolsChanged" | "onStatusChanged">
type LiveRegistration = { signature: string; remove(): void }

/** Attach the existing browser relay as validated tools inside the unified MCP server. */
export async function registerLiveBridge(
  server: McpServer,
  runtime: UnderleafAgentRuntime,
  options: LiveBridgeOptions = {},
): Promise<{ endpoint: string; close(): Promise<void> }> {
  const registrations = new Map<string, LiveRegistration>()
  const reservedNames = getRegisteredMcpToolNames(server)
  const artifacts = createArtifactResultStore()
  let syncQueue = Promise.resolve()
  let closed = false

  const syncTools = (definitions: BrowserToolDefinition[]) => {
    if (closed) return syncQueue
    syncQueue = syncQueue.then(() => updateRegistrations(definitions)).catch((error: unknown) => {
      reportLiveBridgeError("Unable to refresh browser tools", error)
    })
    return syncQueue
  }
  const relayOptions = {
    ...options,
    allowedOrigins: options.allowedOrigins ?? parseAllowedOrigins(),
    onToolsChanged: (definitions: BrowserToolDefinition[]) => { void syncTools(definitions) },
  }
  const relay: AgentBridgeRelay = createAgentBridgeRelay(relayOptions)
  try {
    await relay.start()
    const context = { runtime, actor: actorForMcp(runtime) }

    registerMcpTool(server, context, "listUnderleafTabs", "List Underleaf pages connected to this local bridge and show the selected page.", z.object({}).strict(), () => relay.listUnderleafTabs(), { readOnlyHint: true, openWorldHint: false })
    registerMcpTool(server, context, "selectUnderleafTab", "Select the Underleaf page that subsequent live tools will target.", z.object({ tabId: z.string().trim().min(8).max(128) }).strict(), ({ tabId }) => relay.selectUnderleafTab({ tabId }), { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false })

    await syncTools(await relay.getTools())
    const endpoint = relay.getEndpoint()
    process.stderr.write(`Underleaf live bridge listening at ${endpoint}\n`)
    return {
      endpoint,
      async close() {
        if (closed) return
        closed = true
        const errors: unknown[] = []
        try { await syncQueue } catch (error) { errors.push(error) }
        try { await relay.close() } catch (error) { errors.push(error) }
        for (const registration of registrations.values()) {
          try { registration.remove() } catch (error) { errors.push(error) }
        }
        registrations.clear()
        try { await disposeArtifactResultStore(artifacts) } catch (error) { errors.push(error) }
        if (errors.length) throw new AggregateError(errors, "One or more live bridge resources could not be closed.")
      },
    }
  } catch (error) {
    await relay.close().catch(() => undefined)
    for (const registration of registrations.values()) {
      try { registration.remove() } catch { /* Continue removing registrations created during startup. */ }
    }
    await disposeArtifactResultStore(artifacts).catch(() => undefined)
    throw error
  }

  async function updateRegistrations(definitions: BrowserToolDefinition[]): Promise<void> {
    if (closed) return
    const desired = new Map<string, { source: BrowserToolDefinition; schema: z.ZodType }>()
    const occupied = new Set(reservedNames)
    for (const source of definitions) {
      if (MANAGEMENT_TOOL_NAMES.has(source.name)) continue
      const exposedName = getAvailableToolName(source.name, occupied)
      occupied.add(exposedName)
      try {
        const schema = z.fromJSONSchema(source.inputSchema as Parameters<typeof z.fromJSONSchema>[0])
        desired.set(exposedName, { source, schema })
      } catch (error) {
        reportLiveBridgeError(`Unsupported input schema for live tool '${source.name}'`, error)
      }
    }

    for (const [name, registration] of registrations) {
      if (!desired.has(name)) {
        registration.remove()
        registrations.delete(name)
      }
    }

    for (const [name, item] of desired) {
      const signature = JSON.stringify({ source: item.source, exposedName: name })
      if (registrations.get(name)?.signature === signature) continue
      registrations.get(name)?.remove()
      const registration = registerMcpTool(
        server,
        { runtime, actor: actorForMcp(runtime) },
        name,
        name === item.source.name ? item.source.description : `${item.source.description} (Live tool: ${item.source.name})`,
        item.schema,
        async (args, _context, signal) => storeArtifactResult(await relay.execute(item.source.name, args, { signal }), artifacts),
        toolAnnotations(item.source.annotations),
      )
      registrations.set(name, { signature, remove: () => registration.remove() })
    }
  }
}

function getAvailableToolName(name: string, occupied: Set<string>): string {
  if (!occupied.has(name)) return name
  const base = `underleaf_live_${name}`
  if (!occupied.has(base)) return base
  let suffix = 2
  while (occupied.has(`${base}_${suffix}`)) suffix += 1
  return `${base}_${suffix}`
}

function toolAnnotations(value: BrowserToolDefinition["annotations"]): ToolAnnotations {
  return {
    readOnlyHint: value.readOnlyHint,
    ...(value.destructiveHint === undefined ? {} : { destructiveHint: value.destructiveHint }),
    ...(value.idempotentHint === undefined ? {} : { idempotentHint: value.idempotentHint }),
    ...(value.openWorldHint === undefined ? {} : { openWorldHint: value.openWorldHint }),
  }
}

function reportLiveBridgeError(action: string, error: unknown): void {
  const message = error instanceof Error ? error.message : "unknown error"
  process.stderr.write(`Underleaf live bridge: ${action}: ${message}\n`)
}
