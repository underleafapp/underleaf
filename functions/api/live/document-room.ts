import { createDocumentOperationService } from "@underleaf/application-core/operations"
import type { OperationActor } from "@underleaf/application-core/documents"
import { LiveRoom, type RoomStorage } from "@underleaf/live-room/room"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { createCloudDocumentRepository, type CloudDocumentEnv } from "../agent/cloud-repository"
import { documentChecker } from "../agent/document-checker"
import { markdownOperationExpander } from "../agent/markdown-expander"
import { handleDraftPut } from "../drafts/[id]"
import type { User } from "../utils/auth"
import { Logger } from "../utils/logger"

export type DocumentRoomEnv = CloudDocumentEnv & { AGENT_SESSIONS: KVNamespace }

/** Who a room belongs to. Stored so a restarted object can rebuild its room. */
type RoomIdentity =
  | { kind: "document"; ownerId: string; documentId: string }
  | { kind: "session"; ownerId: string; sessionId: string }

const IDENTITY_KEY = "identity"
const STATE_KEY = "state"
const STATE_VERSION_KEY = "state-version"
const PERSIST_DELAY_MS = 1000
const STORAGE_POLL_MS = 3000

/** Internal headers set by the Pages routes after authentication. */
export const ROOM_HEADERS = {
  userId: "x-underleaf-user",
  peerKind: "x-underleaf-peer",
  identity: "x-underleaf-room",
  /** The caller's role on a shared document: owner, editor or viewer. */
  role: "x-underleaf-role",
} as const

function sessionUser(userId: string): { user: User } {
  return { user: { id: userId } as User }
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })
}

/**
 * One Durable Object per open document (`doc:<id>`) or local-file session
 * (`session:<id>`). It hosts a LiveRoom, its WebSockets, and the single
 * ordered write path for agent operations on that document.
 */
export class DocumentRoom {
  private room: LiveRoom | undefined
  private loading: Promise<LiveRoom> | undefined
  private identity: RoomIdentity | undefined
  private persistTimer: ReturnType<typeof setTimeout> | undefined
  private storagePoll: ReturnType<typeof setInterval> | undefined
  private readonly sockets = new Map<string, WebSocket>()
  private readonly socketUsers = new Map<string, string>()

  constructor(private readonly state: DurableObjectState, private readonly env: DocumentRoomEnv) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const userId = request.headers.get(ROOM_HEADERS.userId)
    if (!userId) return json({ error: "Missing room user" }, 400)
    try {
      switch (url.pathname) {
        case "/session": return await this.startSession(request, userId)
        case "/document": return await this.currentDocument(request, userId)
        case "/connect": return await this.connect(request, userId)
        case "/apply": return await this.apply(request, userId)
        case "/end": return await this.endSession(userId)
        case "/revoke": return this.revoke(userId)
        default: return json({ error: "Not found" }, 404)
      }
    } catch (error) {
      new Logger({ enabled: false }).error("Document room request failed", { error, path: url.pathname })
      return json({ error: error instanceof Error ? error.message : "Room failure" }, 500)
    }
  }

  private async requestedIdentity(request: Request): Promise<RoomIdentity | null> {
    const stored = this.identity ?? await this.state.storage.get<RoomIdentity>(IDENTITY_KEY)
    if (stored) return (this.identity = stored)
    // Routes verify ownership before forwarding. The identity is only kept
    // once the document has loaded for that owner, so a bad request can
    // never claim the room.
    const header = request.headers.get(ROOM_HEADERS.identity)
    if (!header) return null
    const identity = JSON.parse(header) as RoomIdentity
    return identity.kind === "document" ? identity : null
  }

  private async load(identity: RoomIdentity): Promise<LiveRoom> {
    if (this.room) return this.room
    if (this.loading) return this.loading
    this.loading = (async () => {
      if (identity.kind === "session") {
        const document = await this.state.storage.get<UnderleafDocument>("session-document")
        if (!document) throw new Error("This session has ended.")
        const state = await this.state.storage.get<Uint8Array>(STATE_KEY)
        return this.attach(await LiveRoom.create({ document, version: 0, persistence: "bridge", ...(state ? { state } : {}) }))
      }
      const stored = await this.readStored(identity)
      if (!stored) throw new Error("The document does not exist.")
      const [state, stateVersion] = await Promise.all([
        this.state.storage.get<Uint8Array>(STATE_KEY),
        this.state.storage.get<number>(STATE_VERSION_KEY),
      ])
      const resumable = state && stateVersion === stored.version
      if (!this.identity) {
        await this.state.storage.put(IDENTITY_KEY, identity)
        this.identity = identity
      }
      return this.attach(await LiveRoom.create({
        document: stored.document,
        version: stored.version,
        persistence: "storage",
        storage: this.storage(identity),
        ...(resumable ? { state } : {}),
      }))
    })()
    try {
      this.room = await this.loading
      return this.room
    } finally {
      this.loading = undefined
    }
  }

  private attach(room: LiveRoom): LiveRoom {
    room.ydoc.on("update", () => this.schedulePersist())
    return room
  }

  /**
   * Writes that bypass the room (an old client, a lifecycle route, a history
   * restore) only change storage. While people are connected, check the
   * stored version and merge newer ones in so their editors see them.
   */
  private watchStorage(): void {
    if (this.storagePoll || this.identity?.kind !== "document") return
    this.storagePoll = setInterval(() => {
      const room = this.room
      const identity = this.identity
      if (!room || identity?.kind !== "document" || this.sockets.size === 0) {
        clearInterval(this.storagePoll)
        this.storagePoll = undefined
        return
      }
      void this.env.DB.prepare("SELECT version FROM drafts WHERE id = ? AND user_id = ?").bind(identity.documentId, identity.ownerId)
        .first<{ version: number }>()
        .then((row) => row && row.version > room.version ? this.refresh(room, identity) : undefined)
        .catch(() => undefined)
    }, STORAGE_POLL_MS)
  }

  /** Keep the working Yjs state so a restarted object resumes unsaved edits. */
  private schedulePersist(): void {
    if (this.persistTimer) return
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined
      const room = this.room
      if (!room) return
      void this.state.storage.put({ [STATE_KEY]: room.encodeState(), [STATE_VERSION_KEY]: room.version })
    }, PERSIST_DELAY_MS)
  }

  private async readStored(identity: Extract<RoomIdentity, { kind: "document" }>) {
    const repository = createCloudDocumentRepository(this.env, identity.ownerId)
    const read = await repository.read({ kind: "cloud", profile: "personal", documentId: identity.documentId })
    return read.kind === "found" ? { document: read.snapshot.document, version: read.snapshot.serverVersion ?? 0 } : null
  }

  private storage(identity: Extract<RoomIdentity, { kind: "document" }>): RoomStorage {
    const target = { kind: "cloud" as const, profile: "personal", documentId: identity.documentId }
    const repository = () => createCloudDocumentRepository(this.env, identity.ownerId)
    return {
      save: async ({ document, expectedVersion, mutationId }) => {
        const response = await handleDraftPut(
          new Request(`https://room.internal/api/drafts/${encodeURIComponent(identity.documentId)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...document, clientVersion: expectedVersion, mutationId }),
          }),
          this.env as never,
          encodeURIComponent(identity.documentId),
          sessionUser(identity.ownerId) as never,
          new Logger({ enabled: false }),
        )
        if (response.status === 409) return { kind: "conflict" }
        if (!response.ok) return { kind: "failed", message: `Save failed with status ${response.status}` }
        const body = await response.json() as { version?: number }
        return typeof body.version === "number" ? { kind: "saved", version: body.version } : { kind: "failed", message: "Save returned no version" }
      },
      load: () => this.readStored(identity),
      commitAgentWrite: (request) => repository().commitMutation(request),
      findReceipt: (_target, operationId) => repository().findMutationReceipt(target, operationId),
    }
  }

  /** Bring in a version saved without the room before anyone works on it. */
  private async refresh(room: LiveRoom, identity: RoomIdentity): Promise<void> {
    if (identity.kind !== "document") return
    const stored = await this.readStored(identity)
    if (stored && stored.version > room.version) await room.adoptStored(stored)
  }

  private async startSession(request: Request, userId: string): Promise<Response> {
    const existing = await this.state.storage.get<RoomIdentity>(IDENTITY_KEY)
    if (existing) return json({ error: "Session already exists" }, 409)
    const body = await request.json() as { sessionId?: unknown; document?: unknown }
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(body.document)
    if (!parsed.success || typeof body.sessionId !== "string") return json({ error: "A valid document and session id are required" }, 400)
    const identity: RoomIdentity = { kind: "session", ownerId: userId, sessionId: body.sessionId }
    await this.state.storage.put({ [IDENTITY_KEY]: identity, "session-document": parsed.data })
    this.identity = identity
    return json({ ok: true })
  }

  private async endSession(userId: string): Promise<Response> {
    const identity = await this.state.storage.get<RoomIdentity>(IDENTITY_KEY)
    if (!identity || identity.kind !== "session") return json({ error: "Not found" }, 404)
    if (identity.ownerId !== userId) return json({ error: "Not found" }, 404)
    for (const socket of this.sockets.values()) socket.close(1000, "session-ended")
    this.sockets.clear()
    this.room = undefined
    this.identity = undefined
    await this.state.storage.deleteAll()
    return json({ ok: true })
  }

  private async authorized(request: Request, userId: string): Promise<RoomIdentity | Response> {
    const identity = await this.requestedIdentity(request)
    if (!identity) return json({ error: "Not found" }, 404)
    if (identity.ownerId !== userId && !this.sharedRole(request, identity)) return json({ error: "Not found" }, 404)
    return identity
  }

  /**
   * A member's role, set by the Pages route after it checked the document's
   * members. Only document rooms are shared; local-file sessions are not.
   */
  private sharedRole(request: Request, identity: RoomIdentity): "editor" | "viewer" | null {
    if (identity.kind !== "document") return null
    const role = request.headers.get(ROOM_HEADERS.role)
    return role === "editor" || role === "viewer" ? role : null
  }

  /** Close a person's connections after their access changed. */
  private revoke(userId: string): Response {
    for (const [id, socket] of this.sockets) {
      if (this.socketUsers.get(id) !== userId) continue
      try { socket.close(4403, "access-changed") } catch { /* already closed */ }
    }
    return json({ ok: true })
  }

  private async currentDocument(request: Request, userId: string): Promise<Response> {
    const identity = await this.authorized(request, userId)
    if (identity instanceof Response) return identity
    const room = await this.load(identity)
    return json({ document: await room.currentDocument(), version: room.version, status: room.currentStatus })
  }

  private async connect(request: Request, userId: string): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "Expected a WebSocket upgrade" }, 426)
    const identity = await this.authorized(request, userId)
    if (identity instanceof Response) return identity
    const room = await this.load(identity)
    if (room.peerCount === 0) await this.refresh(room, identity)
    const peerKind = request.headers.get(ROOM_HEADERS.peerKind) === "bridge" && identity.kind === "session" ? "bridge" : "person"

    const pair = new WebSocketPair()
    const [client, server] = [pair[0], pair[1]]
    server.accept()
    const id = crypto.randomUUID()
    this.sockets.set(id, server)
    this.socketUsers.set(id, userId)
    const readOnly = identity.ownerId !== userId && this.sharedRole(request, identity) === "viewer"
    room.join({ id, kind: peerKind, userId, readOnly, send: (data) => { try { server.send(data) } catch { /* closed */ } } })
    server.addEventListener("message", (event) => {
      const data = event.data
      if (typeof data === "string") return
      room.receive(id, new Uint8Array(data as ArrayBuffer))
    })
    const close = () => {
      this.socketUsers.delete(id)
      if (!this.sockets.delete(id)) return
      void room.leave(id)
    }
    server.addEventListener("close", close)
    server.addEventListener("error", close)
    this.watchStorage()
    return new Response(null, { status: 101, webSocket: client })
  }

  private async apply(request: Request, userId: string): Promise<Response> {
    const identity = await this.authorized(request, userId)
    if (identity instanceof Response) return identity
    if (identity.kind !== "document") return json({ error: "Agents write local files directly" }, 400)
    const body = await request.json() as { envelope: unknown; actor: OperationActor }
    const room = await this.load(identity)
    await this.refresh(room, identity)
    const target = { kind: "cloud" as const, profile: "personal", documentId: identity.documentId }
    const result = await createDocumentOperationService({
      repository: room.agentRepository(target),
      expandOperations: markdownOperationExpander,
      checkDocument: documentChecker,
    }).apply(body.envelope, body.actor)
    return json(result)
  }
}
