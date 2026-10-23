import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { pathToFileURL } from "node:url"
import path from "node:path"
import { createAgentBridgeRelay, parseAllowedOrigins } from "./agent-bridge-core.mjs"
import { createArtifactResultStore, disposeArtifactResultStore, storeArtifactResult } from "../packages/mcp-server/src/live-bridge/artifact-store.mjs"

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

export function resultForTool(value) {
  let text
  let serializedValue
  try {
    text = JSON.stringify(value)
    if (typeof text !== "string") throw new TypeError("Tool results must serialize to JSON.")
    serializedValue = JSON.parse(text)
  } catch {
    return errorResult("INVALID_RESULT", "The Underleaf tool returned a value that could not be serialized.")
  }
  return {
    content: [{ type: "text", text }],
    ...(isDomainFailure(serializedValue) ? { isError: true } : {}),
  }
}

function isDomainFailure(value) {
  if (value === null || typeof value !== "object") return false
  if (value.success === false || value.ok === false || value.status === "failed") return true
  return value.operation !== null
    && typeof value.operation === "object"
    && !Array.isArray(value.operation)
    && value.operation.ok === false
}

export async function startAgentBridgeMcpServer({ relayOptions = {}, stdin = process.stdin, stdout = process.stdout } = {}) {
  let mcpServer
  let initialized = false
  let closePromise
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
    if (closePromise) return closePromise
    let resolveClose
    let rejectClose
    closePromise = new Promise((resolve, reject) => {
      resolveClose = resolve
      rejectClose = reject
    })
    void performStop().then(resolveClose, rejectClose)
    return closePromise
  }
  const requestStop = () => {
    void stop().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error)
      console.error(`[underleaf-agent-bridge] Shutdown failed: ${detail}`)
    })
  }
  const onSignal = () => requestStop()
  const performStop = async () => {
    const errors = []
    try { await mcpServer.close() } catch (error) { errors.push(error) }
    try { await transport.close() } catch (error) { errors.push(error) }
    try { await relay.close() } catch (error) { errors.push(error) }
    try { await disposeArtifactResultStore(artifactStore) } catch (error) { errors.push(error) }
    process.off("SIGINT", onSignal)
    process.off("SIGTERM", onSignal)
    if (errors.length) throw new AggregateError(errors, "One or more agent bridge resources could not be closed.")
  }
  transport.onclose = requestStop
  transport.onerror = (error) => { console.error(`[underleaf-agent-bridge] stdio transport error: ${error.message}`) }
  process.once("SIGINT", onSignal)
  process.once("SIGTERM", onSignal)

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
