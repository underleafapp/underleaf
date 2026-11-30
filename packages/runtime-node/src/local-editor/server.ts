/// <reference path="./ws.d.ts" />
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import type { Duplex } from "node:stream"
import { WebSocketServer, type WebSocket } from "ws"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import type { LiveFileSession } from "@underleaf/application-core/runtime"
import { RuntimeError } from "../errors"
import { resolveProjectPath } from "../files/paths"
import { openLocalFileRoom, type LocalFileRoom } from "./file-room"
import { editorShell, findEditorDirectory, serveStatic, type EditorTelemetry } from "./static-files"
import { handleConvertImage, handleLocalUpload, serveLocalAsset } from "./uploads"
import { handleLocalHistory } from "./history-routes"
import { createLocalAgentRoutes } from "./agent-routes"
import { handleLocalStyles, localStyleStore } from "./styles-routes"
import type { LocalStyleStore } from "../styles/local-store"
import { handleLocalFiles } from "./files-routes"
import { handleInlineAi } from "./inline-ai-routes"
import type { LocalAgentHost } from "../agent-host/host"

/** Extra routes tried before the editor's own, e.g. the CLI live preview. */
export type LocalEditorMount = (request: IncomingMessage, response: ServerResponse, url: URL) => boolean | Promise<boolean>

export interface LocalEditorServerOptions {
  root: string
  /** Directories that may hold the built editor; the first with an index.html wins. */
  editorDirectories: readonly string[]
  /** Extra static directories by URL prefix, e.g. the font catalog at `/fonts/`. */
  staticRoutes?: Readonly<Record<string, readonly string[]>>
  /** Port to try first; 0 (the default) picks a free one. */
  port?: number
  /** With `port`, fall back to a free port when that one is taken instead of failing. */
  portFallback?: boolean
  mount?: readonly LocalEditorMount[]
  onError?: (message: string) => void
  snapshotDelayMs?: number
  /** Lets the editor hand requests to Claude or Codex on this computer. */
  agents?: LocalAgentHost
  /** When set, the editor sends anonymous usage analytics under this install id. */
  telemetry?: EditorTelemetry
  /** Where saved styles live; the config folder's `styles/` by default. */
  styles?: LocalStyleStore
}

export interface LocalEditorServer {
  /** Origin the server listens on, e.g. http://127.0.0.1:52341 */
  url: string
  /** Open a local file in the editor; one session per file, shared by later calls. */
  openFile(target: Extract<DocumentTarget, { kind: "local" }>): Promise<LiveFileSession>
  /** The running session for a session id, if any. */
  session(sessionId: string): LocalFileRoom | undefined
  close(): Promise<void>
}

const SESSION_PATH = /^\/api\/live\/sessions\/([0-9a-f-]{36})(\/connect)?$/

function json(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(body) })
  response.end(body)
}

/**
 * The local editor: a loopback-only HTTP server that serves the web editor in
 * local mode and hosts one in-process live room per open file. It needs no
 * account. It also serves the home screen's file list for its folder. With
 * `agents`, the editor can start Claude or Codex on the open file and
 * answer inline AI requests with them.
 */
export async function startLocalEditorServer(options: LocalEditorServerOptions): Promise<LocalEditorServer> {
  const editorDirectory = await findEditorDirectory(options.editorDirectories)
  if (!editorDirectory) throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The local editor is not installed with this build. Reinstall Underleaf, or run `bun run build` in a source checkout.")
  const staticDirectories = [editorDirectory]
  const staticRoutes = Object.entries(options.staticRoutes ?? {})
  const rooms = new Map<string, LocalFileRoom>()
  const byPath = new Map<string, LocalFileRoom>()
  const sockets = new Map<string, Set<WebSocket>>()
  const upgrades = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 })
  const agentRoutes = createLocalAgentRoutes(options.agents)
  const styles = options.styles ?? localStyleStore()
  let origin = ""

  const sameHost = (request: IncomingMessage) => {
    const host = request.headers.host ?? ""
    const port = origin.slice(origin.lastIndexOf(":") + 1)
    return host === `127.0.0.1:${port}` || host === `localhost:${port}`
  }
  const sameOrigin = (request: IncomingMessage) => {
    const from = request.headers.origin
    return sameHost(request) && (from === origin || from === origin.replace("127.0.0.1", "localhost"))
  }

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    // Refuse DNS-rebinding hosts: only loopback names may reach documents.
    if (!sameHost(request)) { json(response, 421, { error: "Unknown host" }); return }
    const url = new URL(request.url ?? "/", origin)
    for (const mount of options.mount ?? []) if (await mount(request, response, url)) return
    const method = request.method ?? "GET"
    const session = SESSION_PATH.exec(url.pathname)
    if (session && !session[2] && method === "GET") {
      const room = rooms.get(session[1]!)
      if (!room) { json(response, 404, { error: "This editor session has ended. Run `underleaf open` again." }); return }
      json(response, 200, { document: await room.room.currentDocument(), version: room.room.version, status: room.room.currentStatus })
      return
    }
    if (url.pathname === "/api/auth/me") { json(response, 200, { user: null, local: true }); return }
    const upload = /^\/api\/uploads\/([^/]+)$/.exec(url.pathname)
    if (upload && method === "PUT") {
      // Writes come only from pages this server served.
      if (!sameOrigin(request)) { json(response, 403, { error: "Forbidden" }); return }
      await handleLocalUpload(request, response, upload[1]!, rooms.values(), options.root)
      return
    }
    if (url.pathname === "/api/local/convert-image" && method === "POST") {
      if (!sameOrigin(request)) { json(response, 403, { error: "Forbidden" }); return }
      await handleConvertImage(request, response)
      return
    }
    if (await handleLocalHistory(request, response, url, rooms.values(), sameOrigin(request))) return
    if (await agentRoutes.handle(request, response, url, rooms, sameOrigin(request))) return
    if (await handleInlineAi(request, response, url, options.agents, sameOrigin(request))) return
    if (await handleLocalStyles(request, response, url, { sameOrigin: sameOrigin(request), store: styles })) return
    if (await handleLocalFiles(request, response, url, { root: options.root, styles, sameOrigin: sameOrigin(request), rooms: rooms.values(), openFile: (file) => openFile({ kind: "local", path: file }), closeFile: async (file) => { const room = byPath.get(file); if (room) await endRoom(room) } })) return
    if (url.pathname.startsWith("/api/")) {
      // Client error logs stay on this computer.
      if (/^\/api\/log/.test(url.pathname)) { response.writeHead(204).end(); return }
      json(response, 404, { error: "Not found" })
      return
    }
    if (method !== "GET" && method !== "HEAD") { json(response, 405, { error: "Method not allowed" }); return }
    if (await serveStatic(response, staticDirectories, url.pathname, method, request.headers["accept-encoding"])) return
    const asset = /^\/live\/([^/]+\.assets\/[^/]+\.(?:png|jpe?g|gif|webp|svg|avif|bmp|tiff?|heic|heif))$/i.exec(url.pathname)
    if (asset && await serveLocalAsset(response, asset[1]!, rooms.values(), method)) return
    for (const [prefix, directories] of staticRoutes) {
      if (url.pathname.startsWith(prefix) && await serveStatic(response, directories, url.pathname.slice(prefix.length - 1), method, request.headers["accept-encoding"])) return
    }
    if (/\.[a-z0-9]+$/i.test(url.pathname)) { json(response, 404, { error: "Not found" }); return }
    const shell = await editorShell(editorDirectory, options.telemetry)
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
    response.end(method === "HEAD" ? undefined : shell)
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      options.onError?.(`Local editor request failed: ${error instanceof Error ? error.message : String(error)}`)
      if (!response.headersSent) json(response, 500, { error: "Local editor failure" })
      else response.end()
    })
  })

  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(request.url ?? "/", origin || "http://127.0.0.1")
    const match = SESSION_PATH.exec(url.pathname)
    const room = match?.[2] ? rooms.get(match[1]!) : undefined
    // Only pages served by this server may join: browsers always send Origin.
    if (!room || !sameOrigin(request)) { socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); socket.destroy(); return }
    upgrades.handleUpgrade(request, socket, head, (ws) => {
      const id = crypto.randomUUID()
      const open = sockets.get(room.sessionId) ?? new Set<WebSocket>()
      open.add(ws)
      sockets.set(room.sessionId, open)
      room.room.join({ id, kind: "person", userId: "local", send: (data) => { if (ws.readyState === ws.OPEN) ws.send(data) } })
      ws.on("message", (data, isBinary) => {
        if (!isBinary) return
        const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)
        room.room.receive(id, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
      })
      const leave = () => {
        if (!open.delete(ws)) return
        void room.room.leave(id)
      }
      ws.on("close", leave)
      ws.on("error", leave)
    })
  })

  const listen = (port: number) => new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => { server.off("error", reject); resolve() })
  })
  try { await listen(options.port ?? 0) }
  catch (error) {
    if (!options.portFallback || !options.port) throw error
    await listen(0)
  }
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  const endRoom = async (room: LocalFileRoom) => {
    if (rooms.get(room.sessionId) !== room) return room.closed
    rooms.delete(room.sessionId)
    if (byPath.get(room.path) === room) byPath.delete(room.path)
    for (const ws of sockets.get(room.sessionId) ?? []) ws.close(1000, "session-ended")
    sockets.delete(room.sessionId)
    await room.close()
  }

  async function openFile(target: Extract<DocumentTarget, { kind: "local" }>): Promise<LiveFileSession> {
    const existing = byPath.get(await resolveProjectPath(options.root, target.path))
    const room = existing ?? await openLocalFileRoom({ root: options.root, target, ...(options.onError ? { onError: options.onError } : {}), ...(options.snapshotDelayMs !== undefined ? { snapshotDelayMs: options.snapshotDelayMs } : {}) })
    if (!existing) {
      const again = byPath.get(room.path)
      if (again) { await room.close(); return sessionHandle(again) }
      rooms.set(room.sessionId, room)
      byPath.set(room.path, room)
    }
    return sessionHandle(room)
  }

  return {
    url: origin,
    openFile,
    session: (sessionId) => rooms.get(sessionId),
    async close() {
      agentRoutes.stopAll()
      await Promise.allSettled([...rooms.values()].map(endRoom))
      upgrades.close()
      const stopped = new Promise<void>((resolve) => server.close(() => resolve()))
      server.closeAllConnections()
      await stopped
    },
  }

  function sessionHandle(room: LocalFileRoom): LiveFileSession {
    return { sessionId: room.sessionId, url: `${origin}/live/${room.sessionId}`, path: room.path, closed: room.closed, sync: () => room.sync(), close: () => endRoom(room) }
  }
}
