import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  startDirectAgentConnection,
  type DirectAgentRuntime,
  type DirectAgentConnectionOptions,
} from "./direct-connection"

const definition = {
  name: "readDocument",
  description: "Read the current document.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
}

type FakeEvent = { type: string; [key: string]: unknown }

class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeWebSocket[] = []

  readyState = FakeWebSocket.CONNECTING
  readonly url: string
  readonly sent: string[] = []
  private readonly listeners = new Map<string, Set<(event: FakeEvent) => void>>()

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  addEventListener(type: string, listener: (event: FakeEvent) => void): void {
    const handlers = this.listeners.get(type) ?? new Set()
    handlers.add(listener)
    this.listeners.set(type, handlers)
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN
    this.dispatch({ type: "open" })
  }

  receive(message: unknown): void {
    this.dispatch({ type: "message", data: JSON.stringify(message) })
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(code = 1000, reason = ""): void {
    if (this.readyState === FakeWebSocket.CLOSED) return
    this.readyState = FakeWebSocket.CLOSED
    this.dispatch({ type: "close", code, reason })
  }

  private dispatch(event: FakeEvent): void {
    for (const listener of this.listeners.get(event.type) ?? []) listener(event)
  }
}

function createRuntime(
  definitions: typeof definition[] = [definition],
  execute: DirectAgentRuntime["execute"] = vi.fn(async () => ({ success: true })),
): DirectAgentRuntime {
  return {
    getDefinitions: () => definitions,
    execute,
    subscribe: () => () => {},
  }
}

function latestSocket(): FakeWebSocket {
  const socket = FakeWebSocket.instances.at(-1)
  if (!socket) throw new Error("No fake socket was created")
  return socket
}

function sentMessages(socket: FakeWebSocket): Record<string, unknown>[] {
  return socket.sent.map((message) => JSON.parse(message))
}

async function openReadyConnection(runtime = createRuntime(), options: DirectAgentConnectionOptions = {}) {
  const connection = startDirectAgentConnection(runtime, options)
  const socket = latestSocket()
  socket.open()
  const hello = sentMessages(socket)[0]
  socket.receive({ type: "ready", protocolVersion: 1, selected: true, selectionRequired: false })
  return { connection, socket, hello }
}

describe("direct local agent connection", () => {
  beforeEach(() => {
    FakeWebSocket.instances = []
    vi.stubGlobal("WebSocket", FakeWebSocket)
    window.history.replaceState({}, "", "/")
    document.title = "Underleaf"
  })

  it("sends one page-scoped hello without leaking the URL query", () => {
    window.history.replaceState({}, "", "/draft/123?draft=draft-123&token=private#section")
    document.title = "Draft 123"

    const runtime = createRuntime()
    const connection = startDirectAgentConnection(runtime)
    const socket = latestSocket()
    socket.open()
    const hello = sentMessages(socket)[0]
    socket.receive({ type: "ready", protocolVersion: 1 })

    expect(socket.url).toBe("ws://127.0.0.1:17643/")
    expect(hello).toMatchObject({
      type: "hello",
      protocolVersion: 1,
      page: { url: window.location.origin + "/draft/123?draft=draft-123", title: "Draft 123" },
      tools: [definition],
    })
    expect(hello.tabId).toMatch(/^[A-Za-z0-9_-]{8,128}$/)
    expect(JSON.stringify(hello)).not.toContain("private")

    connection.dispose()
    expect(sentMessages(socket).at(-1)).toEqual({ type: "goodbye" })
  })

  it("routes only named runtime tools and preserves guarded results", async () => {
    const execute = vi.fn(async () => ({
      success: false,
      error: { code: "DOCUMENT_CHANGED", message: "The document changed. Refresh before editing." },
    }))
    const { connection, socket } = await openReadyConnection(createRuntime([definition], execute))

    socket.receive({ type: "request", id: "request-1", method: "getTools" })
    await vi.waitFor(() => expect(sentMessages(socket).at(-1)).toMatchObject({
      type: "response",
      id: "request-1",
      result: [definition],
    }))

    socket.receive({ type: "request", id: "request-2", method: "execute", name: "readDocument", args: { offset: 1 } })
    await vi.waitFor(() => expect(sentMessages(socket).at(-1)).toMatchObject({
      type: "response",
      id: "request-2",
      result: { success: false, error: { code: "DOCUMENT_CHANGED" } },
    }))
    expect(execute).toHaveBeenCalledWith("readDocument", { offset: 1 }, expect.any(AbortSignal))

    socket.receive({ type: "request", id: "request-3", method: "execute", name: "eval", args: {} })
    await vi.waitFor(() => expect(sentMessages(socket).at(-1)).toMatchObject({
      type: "response",
      id: "request-3",
      error: { code: "TOOL_UNAVAILABLE" },
    }))
    expect(execute).toHaveBeenCalledTimes(1)
    connection.dispose()
  })

  it("cancels active editor work when the relay cancels a request", async () => {
    let resolveTool!: (value: unknown) => void
    let signal: AbortSignal | undefined
    const execute = vi.fn((_name: string, _args: unknown, nextSignal?: AbortSignal) => {
      signal = nextSignal
      return new Promise((resolve) => { resolveTool = resolve })
    })
    const { connection, socket } = await openReadyConnection(createRuntime([definition], execute))

    socket.receive({ type: "request", id: "request-cancel", method: "execute", name: "readDocument", args: {} })
    await vi.waitFor(() => expect(execute).toHaveBeenCalled())
    expect(signal?.aborted).toBe(false)
    socket.receive({ type: "cancel", id: "request-cancel" })
    expect(signal?.aborted).toBe(true)
    resolveTool({ success: true })
    await Promise.resolve()
    expect(sentMessages(socket).some((message) => message.type === "response" && message.id === "request-cancel")).toBe(false)
    connection.dispose()
  })

  it("publishes updated definitions and stops on an invalid bridge URL", async () => {
    const definitions = [definition]
    let publish!: () => void
    const runtime: DirectAgentRuntime = {
      getDefinitions: () => definitions,
      execute: vi.fn(async () => null),
      subscribe: (listener) => { publish = listener; return () => {} },
    }
    const { connection, socket } = await openReadyConnection(runtime)
    window.history.replaceState({}, "", "/new?draft=draft-after-nav&access_token=private-session#fragment")
    document.title = "New document"
    definitions.push({ ...definition, name: "exportPdf" })
    publish()
    expect(sentMessages(socket).at(-1)).toMatchObject({
      type: "tools_changed",
      tools: [{ name: "readDocument" }, { name: "exportPdf" }],
      page: { url: window.location.origin + "/new?draft=draft-after-nav", title: "New document" },
    })
    expect(JSON.stringify(sentMessages(socket).at(-1))).not.toContain("private-session")
    connection.dispose()

    const blocked = startDirectAgentConnection(createRuntime(), { url: "ws://bridge.attacker.test:17643/" })
    expect(blocked.getStatus().code).toBe("INVALID_URL")
    expect(FakeWebSocket.instances).toHaveLength(1)
    blocked.dispose()
  })

  it("rejects malformed artifact base64 before returning it to the relay", async () => {
    const runtime = createRuntime([definition], vi.fn(async () => ({
      success: true,
      filename: "draft.pdf",
      byteLength: 1,
      mimeType: "application/pdf",
      bytesBase64: "%",
    })))
    const { connection, socket } = await openReadyConnection(runtime)
    socket.receive({ type: "request", id: "bad-artifact", method: "execute", name: "readDocument", args: {} })
    await vi.waitFor(() => expect(sentMessages(socket).at(-1)).toMatchObject({
      type: "response",
      id: "bad-artifact",
      error: { code: "ARTIFACT_LIMIT_EXCEEDED" },
    }))
    connection.dispose()
  })
})
