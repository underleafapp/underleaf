import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { pathToFileURL } from "node:url"
import path from "node:path"
import { createAgentBridgeRelay, parseAllowedOrigins } from "./agent-bridge-core.mjs"
import { createArtifactResultStore, storeArtifactResult } from "../packages/mcp-server/src/live-bridge/artifact-store.mjs"

function jsonText(value) {
  try {
    return JSON.stringify(value)
  } catch {
    return JSON.stringify({ success: false, error: { code: "INVALID_RESULT", message: "The Underleaf tool returned a value that could not be serialized." } })
  }
}

function errorResult(code, message) {
  return {
    content: [{ type: "text", text: jsonText({ success: false, error: { code, message } }) }],
    isError: true,
  }
}

function resultForTool(value) {
  const failed = value !== null && typeof value === "object" && "success" in value && value.success === false
  return {
    content: [{ type: "text", text: jsonText(value) }],
    ...(failed ? { isError: true } : {}),
  }
}

export async function startAgentBridgeMcpServer({ relayOptions = {}, stdin = process.stdin, stdout = process.stdout } = {}) {
  let mcpServer
  let initialized = false
  let closing = false
  const relay = createAgentBridgeRelay({
    allowedOrigins: parseAllowedOrigins(),
    ...relayOptions,
    onToolsChanged: () => {
      if (initialized && mcpServer) void mcpServer.sendToolListChanged().catch(() => {})
    },
  })
  const endpoint = await relay.start()
  mcpServer = new Server({ name: "underleaf-local-agent", version: "1.0.0" }, {
    capabilities: { tools: { listChanged: true } },
    instructions: "Use listUnderleafTabs to inspect connected Underleaf pages. One connected page is selected automatically. When multiple pages are connected, select the intended page with selectUnderleafTab before using app or editor tools. Selection is pinned; if that page disconnects, select another page explicitly.",
  })
  mcpServer.oninitialized = () => { initialized = true }
  const artifactStore = createArtifactResultStore()

  mcpServer.setRequestHandler(ListToolsRequestSchema, async (_request, extra) => {
    try {
      const definitions = await relay.getTools({ signal: extra.signal })
      return {
        tools: definitions.map((definition) => ({
          name: definition.name,
          description: definition.description,
          inputSchema: definition.inputSchema,
          annotations: definition.annotations,
        })),
      }
    } catch {
      // A temporarily disconnected browser contributes no tools. When it reconnects,
      // the relay sends tools/list_changed so the MCP host can ask again.
      return { tools: [] }
    }
  })

  mcpServer.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const name = request.params.name
    try {
      const result = await relay.execute(name, request.params.arguments ?? {}, { signal: extra.signal })
      return resultForTool(await storeArtifactResult(result, artifactStore))
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code.slice(0, 100)
        : "TOOL_FAILED"
      const message = error instanceof Error ? error.message.slice(0, 1_000) : "The Underleaf tool failed."
      return errorResult(code, message)
    }
  })

  const transport = new StdioServerTransport(stdin, stdout, { maxBufferSize: 16 * 1024 * 1024 })
  const stop = async () => {
    if (closing) return
    closing = true
    try { await mcpServer.close() } catch {}
    try { await transport.close() } catch {}
    await relay.close()
  }
  transport.onclose = () => { void stop() }
  transport.onerror = (error) => { console.error(`[underleaf-agent-bridge] stdio transport error: ${error.message}`) }
  process.once("SIGINT", () => { void stop() })
  process.once("SIGTERM", () => { void stop() })

  console.error(`[underleaf-agent-bridge] Waiting for Underleaf tabs at ${relay.getEndpoint()}`)
  console.error(`[underleaf-agent-bridge] Allowed app origins: ${[...parseAllowedOrigins()].join(", ")}`)
  try {
    await mcpServer.connect(transport)
  } catch (error) {
    await stop()
    throw error
  }
  return { relay, mcpServer, transport, endpoint, close: stop }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  startAgentBridgeMcpServer().catch((error) => {
    const detail = error instanceof Error ? error.message : String(error)
    if (error && typeof error === "object" && "code" in error && error.code === "EADDRINUSE") {
      console.error("[underleaf-agent-bridge] Port 17643 is already in use. Close the other Underleaf agent bridge and restart this MCP process.")
    } else {
      console.error(`[underleaf-agent-bridge] ${detail}`)
    }
    process.exitCode = 1
  })
}
