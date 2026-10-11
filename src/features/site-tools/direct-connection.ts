import type { AgentToolDefinition } from "./runtime"

const DEFAULT_URL = "ws://127.0.0.1:17643/"
const PROTOCOL_VERSION = 1
const MAX_MESSAGE_BYTES = 12 * 1024 * 1024
const MAX_TOOLS = 100
const MAX_ACTIVE_CALLS = 32
const MAX_BINARY_BYTES = 8 * 1024 * 1024
const MAX_BASE64_LENGTH = 4 * Math.ceil(MAX_BINARY_BYTES / 3)
const RECONNECT_START_MS = 500
const RECONNECT_MAX_MS = 10_000

export interface DirectAgentRuntime {
  getDefinitions(): readonly AgentToolDefinition[]
  execute(name: string, args: unknown, signal?: AbortSignal): Promise<unknown>
  subscribe?(listener: () => void): () => void
}

export interface DirectAgentConnectionStatus {
  state: "connecting" | "connected" | "disconnected" | "blocked"
  code: string
  message: string
}

export interface DirectAgentConnectionOptions {
  /** A loopback ws:// or wss:// URL. Defaults to ws://127.0.0.1:17643/. */
  url?: string
  reconnectStartMs?: number
  reconnectMaxMs?: number
}

export interface DirectAgentConnection {
  dispose(): void
  getStatus(): DirectAgentConnectionStatus
  subscribeStatus(listener: (status: DirectAgentConnectionStatus) => void): () => void
}

const connections = new WeakMap<object, DirectAgentConnection>()

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

function validateToolDefinitions(value: readonly AgentToolDefinition[]): AgentToolDefinition[] {
  if (!Array.isArray(value) || value.length > MAX_TOOLS) {
    throw new Error(`The Underleaf runtime must provide at most ${MAX_TOOLS} tools.`)
  }
  const names = new Set<string>()
  for (const [index, tool] of value.entries()) {
    if (!isRecord(tool)
      || typeof tool.name !== "string"
      || !/^[A-Za-z0-9_.-]{1,128}$/.test(tool.name)
      || typeof tool.description !== "string"
      || tool.description.length > 4_000
      || !isRecord(tool.inputSchema)
      || tool.inputSchema.type !== "object"
      || !isRecord(tool.annotations)
      || typeof tool.annotations.readOnlyHint !== "boolean") {
      throw new Error(`Underleaf tool definition ${index + 1} is malformed.`)
    }
    if (names.has(tool.name)) throw new Error(`Underleaf has duplicate tool name “${tool.name}”.`)
    names.add(tool.name)
  }
  const serialized = JSON.stringify(value)
  if (byteLength(serialized) > 512 * 1024) throw new Error("Underleaf tool definitions exceed the bridge limit.")
  return value.map((tool) => ({ ...tool }))
}

function boundedSerialize(value: unknown): string {
  let serialized: string | undefined
  try {
    serialized = JSON.stringify(value)
  } catch {
    throw new Error("The tool result could not be serialized as JSON.")
  }
  if (typeof serialized !== "string" || byteLength(serialized) > MAX_MESSAGE_BYTES) {
    throw new Error(`The tool result exceeds the ${MAX_MESSAGE_BYTES}-byte bridge limit.`)
  }
  return serialized
}

function validateBase64Artifact(value: unknown): void {
  if (!isRecord(value) || typeof value.bytesBase64 !== "string") return
  const encoded = value.bytesBase64
  if (encoded.length > MAX_BASE64_LENGTH || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw Object.assign(new Error("The exported artifact exceeds the 8 MiB limit or has invalid base64 data."), { code: "ARTIFACT_LIMIT_EXCEEDED" })
  }
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0
  const decodedBytes = Math.floor(encoded.length * 3 / 4) - padding
  if (decodedBytes > MAX_BINARY_BYTES) {
    throw Object.assign(new Error("The exported artifact exceeds the 8 MiB limit."), { code: "ARTIFACT_LIMIT_EXCEEDED" })
  }
}

function normalizeBridgeUrl(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error("The local agent bridge URL is invalid.")
  }
  if (!["ws:", "wss:"].includes(url.protocol)
    || !["localhost", "127.0.0.1"].includes(url.hostname.toLowerCase())
    || (url.port && url.port !== "17643")
    || url.username
    || url.password
    || url.search
    || url.hash) {
    throw new Error("The local agent bridge URL must use ws:// or wss:// on localhost or 127.0.0.1:17643.")
  }
  url.port = "17643"
  return url.toString()
}

function createPageTabId(): string {
  return globalThis.crypto?.randomUUID?.().replaceAll("-", "")
    ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
}

// Module-scoped so React StrictMode remounts in the same page retain their identity,
// while duplicated tabs receive distinct ids instead of copying sessionStorage state.
const PAGE_TAB_ID = createPageTabId()

function getSafePageInfo(): { url: string; title: string } {
  if (typeof window === "undefined") return { url: "", title: "" }
  const pageUrl = new URL(window.location.href)
  const draft = pageUrl.searchParams.get("draft")
  const draftQuery = draft && draft.length <= 512 ? `?draft=${encodeURIComponent(draft)}` : ""
  return {
    url: `${window.location.origin}${window.location.pathname}${draftQuery}`.slice(0, 4_096),
    title: typeof document === "undefined" ? "" : document.title.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 200),
  }
}

function bridgeFailureMessage(url: string): string {
  const origin = window.location.origin
  const mixedContent = window.location.protocol === "https:" && url.startsWith("ws:")
    ? " This secure page may require a trusted local TLS certificate and a wss:// bridge URL."
    : ""
  return `Could not reach the local agent bridge. Start the Underleaf agent bridge and allow the exact app origin ${origin}.${mixedContent}`
}

/** Connects the current page runtime to the local stdio MCP companion. */
export function startDirectAgentConnection(
  runtime: DirectAgentRuntime,
  options: DirectAgentConnectionOptions = {},
): DirectAgentConnection {
  const existing = connections.get(runtime)
  if (existing) return existing

  let disposed = false
  let blocked = false
  let socket: WebSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectDelay = options.reconnectStartMs ?? RECONNECT_START_MS
  const reconnectMax = Math.max(reconnectDelay, options.reconnectMaxMs ?? RECONNECT_MAX_MS)
  const tabId = PAGE_TAB_ID
  const listeners = new Set<(status: DirectAgentConnectionStatus) => void>()
  const activeCalls = new Map<string, AbortController>()
  let ready = false
  let currentStatus: DirectAgentConnectionStatus = {
    state: "disconnected",
    code: "WAITING_FOR_BROWSER",
    message: "Waiting for the local agent bridge.",
  }
  let bridgeUrl = DEFAULT_URL

  const setStatus = (status: DirectAgentConnectionStatus) => {
    currentStatus = status
    for (const listener of listeners) {
      try { listener(status) } catch {}
    }
  }

  const notifyDefinitionsChanged = () => {
    if (!ready || !socket || socket.readyState !== WebSocket.OPEN) return
    try {
      socket.send(boundedSerialize({
        type: "tools_changed",
        tools: validateToolDefinitions(runtime.getDefinitions()),
        page: getSafePageInfo(),
      }))
    } catch (error) {
      setStatus({
        state: "blocked",
        code: "INVALID_TOOLS",
        message: error instanceof Error ? error.message : "Underleaf supplied invalid tool definitions.",
      })
      blocked = true
      socket.close(1002, "Invalid tool definitions")
    }
  }

  const respond = (targetSocket: WebSocket, id: string, result?: unknown, error?: { code: string; message: string }) => {
    if (socket !== targetSocket || targetSocket.readyState !== WebSocket.OPEN) return
    try {
      const response = error ? { type: "response", id, error } : { type: "response", id, result: result === undefined ? null : result }
      targetSocket.send(boundedSerialize(response))
    } catch (cause) {
      try {
        targetSocket.send(boundedSerialize({
          type: "response",
          id,
          error: { code: "TOOL_RESULT_TOO_LARGE", message: cause instanceof Error ? cause.message : "The tool result exceeded the bridge limit." },
      }))
      } catch {
        targetSocket.close(1009, "Tool result exceeded bridge limit")
      }
    }
  }

  const handleRequest = async (targetSocket: WebSocket, message: Record<string, unknown>) => {
    if (typeof message.id !== "string" || message.id.length < 1 || message.id.length > 100) return
    if (message.method === "getTools") {
      try {
        respond(targetSocket, message.id, validateToolDefinitions(runtime.getDefinitions()))
      } catch (error) {
        respond(targetSocket, message.id, undefined, {
          code: "INVALID_TOOLS",
          message: error instanceof Error ? error.message : "Underleaf tool definitions are unavailable.",
        })
      }
      return
    }
    if (message.method !== "execute"
      || typeof message.name !== "string"
      || !isRecord(message.args)
      || activeCalls.size >= MAX_ACTIVE_CALLS) {
      respond(targetSocket, message.id, undefined, {
        code: activeCalls.size >= MAX_ACTIVE_CALLS ? "TOO_MANY_REQUESTS" : "INVALID_REQUEST",
        message: activeCalls.size >= MAX_ACTIVE_CALLS ? "The browser already has too many active agent tool calls." : "The bridge request is malformed.",
      })
      return
    }

    let definitions: AgentToolDefinition[]
    try {
      definitions = validateToolDefinitions(runtime.getDefinitions())
    } catch (error) {
      respond(targetSocket, message.id, undefined, { code: "INVALID_TOOLS", message: error instanceof Error ? error.message : "Underleaf tools are unavailable." })
      return
    }
    if (!definitions.some((tool) => tool.name === message.name)) {
      respond(targetSocket, message.id, undefined, { code: "TOOL_UNAVAILABLE", message: "This tool is not available on the current Underleaf page." })
      return
    }
    if (activeCalls.has(message.id)) {
      respond(targetSocket, message.id, undefined, { code: "DUPLICATE_REQUEST", message: "The bridge request id is already active." })
      return
    }

    const controller = new AbortController()
    activeCalls.set(message.id, controller)
    try {
      const result = await runtime.execute(message.name, message.args, controller.signal)
      validateBase64Artifact(result)
      if (!controller.signal.aborted && activeCalls.get(message.id) === controller) respond(targetSocket, message.id, result)
    } catch (error) {
      if (!controller.signal.aborted && activeCalls.get(message.id) === controller) {
        respond(targetSocket, message.id, undefined, {
          code: isRecord(error) && typeof error.code === "string" ? error.code.slice(0, 100) : "TOOL_FAILED",
          message: error instanceof Error ? error.message.slice(0, 1_000) : "The Underleaf tool failed.",
        })
      }
    } finally {
      if (activeCalls.get(message.id) === controller) activeCalls.delete(message.id)
    }
  }

  const onDefinitionsChanged = runtime.subscribe?.(notifyDefinitionsChanged)

  const connect = () => {
    if (disposed || blocked || typeof window === "undefined" || typeof WebSocket === "undefined") return
    ready = false
    setStatus({ state: "connecting", code: "CONNECTING", message: "Connecting to the local agent bridge." })
    let nextSocket: WebSocket
    try {
      nextSocket = new WebSocket(bridgeUrl)
    } catch {
      scheduleReconnect()
      return
    }
    socket = nextSocket

    nextSocket.addEventListener("open", () => {
      if (disposed || socket !== nextSocket) return
      try {
        nextSocket.send(boundedSerialize({
          type: "hello",
          protocolVersion: PROTOCOL_VERSION,
          tabId,
          page: getSafePageInfo(),
          tools: validateToolDefinitions(runtime.getDefinitions()),
        }))
      } catch (error) {
        blocked = true
        setStatus({ state: "blocked", code: "INVALID_TOOLS", message: error instanceof Error ? error.message : "Underleaf tool definitions are invalid." })
        nextSocket.close(1002, "Invalid tool definitions")
      }
    })

    nextSocket.addEventListener("message", (event) => {
      if (disposed || socket !== nextSocket || typeof event.data !== "string") return
      if (byteLength(event.data) > MAX_MESSAGE_BYTES) {
        blocked = true
        setStatus({ state: "blocked", code: "MESSAGE_TOO_LARGE", message: "The local agent bridge sent an oversized message." })
        nextSocket.close(1009, "Bridge message too large")
        return
      }
      let message: unknown
      try { message = JSON.parse(event.data) } catch {
        blocked = true
        setStatus({ state: "blocked", code: "INVALID_MESSAGE", message: "The local agent bridge sent malformed JSON." })
        nextSocket.close(1002, "Invalid bridge JSON")
        return
      }
      if (!isRecord(message) || typeof message.type !== "string") return
      if (message.type === "ready") {
        if (message.protocolVersion !== PROTOCOL_VERSION) {
          blocked = true
          setStatus({ state: "blocked", code: "PROTOCOL_VERSION", message: "The Underleaf agent bridge uses an unsupported protocol version." })
          nextSocket.close(1002, "Unsupported bridge protocol")
          return
        }
        ready = true
        reconnectDelay = options.reconnectStartMs ?? RECONNECT_START_MS
        setStatus({ state: "connected", code: "CONNECTED", message: "Connected to the local Underleaf agent bridge." })
        return
      }
      if (message.type === "status") {
        const code = typeof message.code === "string" ? message.code : "BRIDGE_ERROR"
        const statusMessage = typeof message.message === "string" ? message.message.slice(0, 1_000) : "The local agent bridge rejected this connection."
        if (code === "PROTOCOL_ERROR") {
          blocked = true
          ready = false
          setStatus({ state: "blocked", code, message: statusMessage })
        } else {
          setStatus({ state: "disconnected", code, message: statusMessage })
        }
        return
      }
      if (message.type === "cancel") {
        if (typeof message.id === "string") {
          activeCalls.get(message.id)?.abort()
          activeCalls.delete(message.id)
        }
        return
      }
      if (message.type === "request") void handleRequest(nextSocket, message)
    })

    nextSocket.addEventListener("error", () => {
      if (!disposed && socket === nextSocket && !blocked) {
        setStatus({ state: "disconnected", code: "CONNECTION_FAILED", message: bridgeFailureMessage(bridgeUrl) })
      }
    })
    nextSocket.addEventListener("close", (event) => {
      if (socket !== nextSocket) return
      ready = false
      for (const controller of activeCalls.values()) controller.abort()
      activeCalls.clear()
      socket = null
      if (disposed || blocked) return
      const message = event.reason || bridgeFailureMessage(bridgeUrl)
      setStatus({ state: "disconnected", code: "CONNECTION_CLOSED", message })
      scheduleReconnect()
    })
  }

  function scheduleReconnect() {
    if (disposed || blocked || reconnectTimer) return
    setStatus({ state: "disconnected", code: "RETRYING", message: bridgeFailureMessage(bridgeUrl) })
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      connect()
    }, reconnectDelay)
    reconnectDelay = Math.min(reconnectMax, Math.max(reconnectDelay * 2, RECONNECT_START_MS))
  }

  let connection: DirectAgentConnection
  const dispose = () => {
    if (disposed) return
    disposed = true
    onDefinitionsChanged?.()
    if (reconnectTimer) clearTimeout(reconnectTimer)
    reconnectTimer = null
    const socketToClose = socket
    if (socketToClose?.readyState === WebSocket.OPEN && ready) {
      try { socketToClose.send(boundedSerialize({ type: "goodbye" })) } catch {}
    }
    ready = false
    for (const controller of activeCalls.values()) controller.abort()
    activeCalls.clear()
    socketToClose?.close(1000, "Underleaf page unmounted")
    socket = null
    listeners.clear()
    if (connections.get(runtime) === connection) connections.delete(runtime)
  }

  connection = {
    dispose,
    getStatus: () => currentStatus,
    subscribeStatus(listener) {
      listeners.add(listener)
      listener(currentStatus)
      return () => listeners.delete(listener)
    },
  }
  connections.set(runtime, connection)

  try {
    bridgeUrl = normalizeBridgeUrl(options.url ?? DEFAULT_URL)
  } catch (error) {
    blocked = true
    setStatus({ state: "blocked", code: "INVALID_URL", message: error instanceof Error ? error.message : "The local agent bridge URL is invalid." })
    return connection
  }
  connect()
  return connection
}
