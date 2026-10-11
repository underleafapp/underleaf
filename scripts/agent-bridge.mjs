import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { pathToFileURL } from "node:url"
import path from "node:path"
import { tmpdir } from "node:os"
import { createHash, randomUUID } from "node:crypto"
import { chmod, mkdtemp, writeFile } from "node:fs/promises"
import { createAgentBridgeRelay, parseAllowedOrigins } from "./agent-bridge-core.mjs"

const MAX_ARTIFACT_BYTES = 8 * 1024 * 1024
const MAX_ARTIFACT_COUNT = 50
const MAX_ARTIFACT_TOTAL_BYTES = 64 * 1024 * 1024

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

function decodeArtifact(value) {
  if (value === null || typeof value !== "object" || value.success !== true || typeof value.bytesBase64 !== "string") return null
  const encoded = value.bytesBase64
  if (encoded.length > 4 * Math.ceil(MAX_ARTIFACT_BYTES / 3)
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw Object.assign(new Error("The exported artifact contains invalid or oversized base64 data."), { code: "ARTIFACT_LIMIT_EXCEEDED" })
  }
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0
  const byteLength = Math.floor(encoded.length * 3 / 4) - padding
  if (byteLength > MAX_ARTIFACT_BYTES || value.byteLength !== byteLength) {
    throw Object.assign(new Error("The exported artifact exceeds 8 MiB or its byte length is inconsistent."), { code: "ARTIFACT_LIMIT_EXCEEDED" })
  }
  if (typeof value.filename !== "string" || value.filename.length < 1 || value.filename.length > 240
    || /[\\/\u0000-\u001f\u007f]/.test(value.filename)) {
    throw Object.assign(new Error("The exported artifact has an unsafe filename."), { code: "INVALID_ARTIFACT" })
  }
  if (typeof value.mimeType !== "string" || value.mimeType.length < 1 || value.mimeType.length > 200
    || /[\r\n]/.test(value.mimeType)) {
    throw Object.assign(new Error("The exported artifact has an invalid MIME type."), { code: "INVALID_ARTIFACT" })
  }
  return { encoded, bytes: Buffer.from(encoded, "base64"), byteLength }
}

async function storeArtifactResult(value, store) {
  const artifact = decodeArtifact(value)
  if (!artifact) return value
  if (store.count >= MAX_ARTIFACT_COUNT || store.totalBytes + artifact.byteLength > MAX_ARTIFACT_TOTAL_BYTES) {
    throw Object.assign(new Error("This MCP process has reached its retained artifact limit. Start a new bridge process to save more exports."), { code: "ARTIFACT_STORAGE_LIMIT" })
  }
  if (!store.directory) {
    store.directory = await mkdtemp(path.join(tmpdir(), "underleaf-agent-artifacts-"))
    await chmod(store.directory, 0o700)
  }
  const extension = path.extname(value.filename).toLowerCase()
  const safeExtension = /^\.[a-z0-9]{1,12}$/.test(extension) ? extension : ""
  const artifactPath = path.join(store.directory, randomUUID() + safeExtension)
  await writeFile(artifactPath, artifact.bytes, { flag: "wx", mode: 0o600 })
  store.count += 1
  store.totalBytes += artifact.byteLength
  const { bytesBase64: _bytesBase64, ...metadata } = value
  return {
    ...metadata,
    artifactPath,
    byteLength: artifact.byteLength,
    sha256: createHash("sha256").update(artifact.bytes).digest("hex"),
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
  const artifactStore = { directory: null, count: 0, totalBytes: 0 }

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
