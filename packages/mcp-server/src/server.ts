import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { createNodeRuntime } from "@underleaf/runtime-node/runtime"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { registerUnderleafTools } from "./tools"
import { registerLiveBridge, type LiveBridgeOptions } from "./live-bridge/register"

export interface RunMcpServerOptions {
  projectRoot: string
  stateDirectory?: string
  live?: boolean
  liveRelayOptions?: LiveBridgeOptions
  runtime?: UnderleafAgentRuntime & { close?: () => Promise<void> }
  createRuntime?: (options: { projectRoot: string; stateDirectory?: string; source: "mcp" }) => Promise<UnderleafAgentRuntime & { close(): Promise<void> }>
  signal?: AbortSignal
}

export interface UnderleafMcpServer {
  server: McpServer
  liveEndpoint?: string
  close(): Promise<void>
}

/** Build one official MCP server and optionally attach the validated browser relay. */
export async function createUnderleafMcpServer(options: RunMcpServerOptions): Promise<UnderleafMcpServer> {
  const runtime = options.runtime ?? await (options.createRuntime ?? createNodeRuntime)({
    projectRoot: options.projectRoot,
    ...(options.stateDirectory ? { stateDirectory: options.stateDirectory } : {}),
    source: "mcp",
  })
  const server = new McpServer({ name: "underleaf", version: "0.1.0" }, { maxToolInputElements: 50_000 })
  let liveBridge: Awaited<ReturnType<typeof registerLiveBridge>> | undefined
  try {
    registerUnderleafTools(server, runtime, options.projectRoot)
    if (options.live) liveBridge = await registerLiveBridge(server, runtime, options.liveRelayOptions)
  } catch (error) {
    await liveBridge?.close().catch(() => undefined)
    await server.close().catch(() => undefined)
    await runtime.close?.().catch(() => undefined)
    throw error
  }

  let closing: Promise<void> | undefined
  return {
    server,
    ...(liveBridge ? { liveEndpoint: liveBridge.endpoint } : {}),
    close() {
      if (!closing) closing = closeResources(liveBridge, server, runtime)
      return closing
    },
  }
}

/** Run the official MCP stdio transport, keeping protocol messages on stdout. */
export async function runMcpServer(options: RunMcpServerOptions): Promise<void> {
  const controller = await createUnderleafMcpServer(options)
  const server = controller.server
  const transport = new StdioServerTransport()

  let finish!: () => void
  const finished = new Promise<void>((resolve) => { finish = resolve })
  let closing: Promise<void> | undefined
  const close = (): Promise<void> => {
    if (!closing) closing = controller.close().finally(finish)
    return closing
  }
  const requestClose = () => { void close().catch(() => undefined) }
  const handleSignal = requestClose
  const handleInputEnd = requestClose
  const onAbort = requestClose
  transport.onclose = finish
  transport.onerror = (error) => process.stderr.write(`Underleaf MCP transport error: ${error.message}\n`)
  process.once("SIGINT", handleSignal)
  process.once("SIGTERM", handleSignal)
  process.stdin.once("end", handleInputEnd)
  options.signal?.addEventListener("abort", onAbort, { once: true })

  try {
    await server.connect(transport)
    if (options.signal?.aborted) requestClose()
    await finished
  } finally {
    process.off("SIGINT", handleSignal)
    process.off("SIGTERM", handleSignal)
    process.stdin.off("end", handleInputEnd)
    options.signal?.removeEventListener("abort", onAbort)
    await close().catch((error: unknown) => {
      process.stderr.write(`Underleaf MCP server shutdown failed: ${error instanceof Error ? error.message : "unknown error"}\n`)
    })
  }
}

async function closeResources(
  liveBridge: Awaited<ReturnType<typeof registerLiveBridge>> | undefined,
  server: McpServer,
  runtime: UnderleafAgentRuntime & { close?: () => Promise<void> },
): Promise<void> {
  const errors: unknown[] = []
  try { await liveBridge?.close() } catch (error) { errors.push(error) }
  try { await server.close() } catch (error) { errors.push(error) }
  try { await runtime.close?.() } catch (error) { errors.push(error) }
  if (errors.length) throw new AggregateError(errors, "One or more Underleaf MCP resources could not be closed.")
}
