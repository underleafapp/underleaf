import * as Y from "yjs"
import * as encoding from "lib0/encoding"
import * as decoding from "lib0/decoding"
import * as syncProtocol from "y-protocols/sync"
import * as awarenessProtocol from "y-protocols/awareness"
import { canonicalJson, documentRevision } from "@underleaf/document-core/digest"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { applyBlockChange } from "./block-diff"
import { createDocumentYDoc, readDocument, validateDocument, type DocumentMetadata } from "./document"
import { repairDuplicateIds } from "./id-repair"
import { MESSAGE, decodeJson, encodeJson, type RoomStatus, type SaveState } from "./protocol"

export type RoomOrigin =
  | { kind: "person"; userId: string; connectionId: string }
  | { kind: "external" }
  | { kind: "system" }

export interface RoomPeer {
  id: string
  kind: "person" | "bridge"
  userId: string
  /** A viewer: receives the document and presence, but its edits are ignored. */
  readOnly?: boolean
  send(message: Uint8Array): void
}

export interface LiveRoomOptions {
  document: UnderleafDocument
  version: number
  /** Snapshots go to connected file bridges; "bridge" is the only mode. */
  persistence?: "bridge"
  /** Working Yjs state saved by an earlier instance of this room, based on `document`. */
  state?: Uint8Array
  now?: () => string
  snapshotDelayMs?: number
  setTimer?: (callback: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

const metadataOf = (document: UnderleafDocument): DocumentMetadata => ({ title: document.title, publishing: document.publishing, variables: document.variables })

function invalidBlockId(document: UnderleafDocument, path: (string | number)[]): string | undefined {
  if (path[0] !== "content" || typeof path[1] !== "number") return undefined
  const block = document.content[path[1]] as { id?: unknown } | undefined
  return typeof block?.id === "string" ? block.id : undefined
}

/**
 * The single authority for one open document: it holds the shared Y.Doc,
 * relays updates and presence, merges changes made on disk, and sends
 * validated V2 snapshots to the file bridge. It has no transport.
 */
export class LiveRoom {
  readonly ydoc: Y.Doc
  readonly awareness: awarenessProtocol.Awareness
  private readonly peers = new Map<string, RoomPeer>()
  private readonly peerClients = new Map<string, Set<number>>()
  private head: { document: UnderleafDocument; revision: string; version: number }
  private status: RoomStatus
  private timer: unknown
  private dirty = false
  private queue: Promise<unknown> = Promise.resolve()
  private readonly now: () => string

  static async create(options: LiveRoomOptions): Promise<LiveRoom> {
    return new LiveRoom(options, await documentRevision(options.document))
  }

  private constructor(private readonly options: LiveRoomOptions, revision: string) {
    this.now = options.now ?? (() => new Date().toISOString())
    if (options.state) {
      this.ydoc = new Y.Doc()
      Y.applyUpdate(this.ydoc, options.state)
    } else this.ydoc = createDocumentYDoc(options.document)
    this.awareness = new awarenessProtocol.Awareness(this.ydoc)
    this.awareness.setLocalState(null)
    // The merge base is the document as the room holds it. Yjs drops redundant leaves (an empty text
    // before an inline reference); a raw-file base would make those blocks look edited live, and the
    // next outside write to them would be thrown away as a conflict.
    const held = options.state ? undefined : validateDocument(readDocument(this.ydoc, options.document, metadataOf(options.document), options.document.updatedAt))
    this.head = { document: held?.ok ? held.document : options.document, revision, version: options.version }
    this.dirty = options.state !== undefined
    this.status = { save: "saved", version: options.version, revision, disk: "disconnected" }

    this.ydoc.on("update", (update: Uint8Array, origin: unknown) => {
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, MESSAGE.sync)
      syncProtocol.writeUpdate(encoder, update)
      const message = encoding.toUint8Array(encoder)
      const sender = origin && typeof origin === "object" && "connectionId" in origin ? (origin as { connectionId: string }).connectionId : undefined
      for (const peer of this.peers.values()) if (peer.id !== sender) peer.send(message)
      if (!(origin && typeof origin === "object" && (origin as RoomOrigin).kind === "system")) this.markDirty()
    })
    this.awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      const changed = [...added, ...updated, ...removed]
      if (typeof origin === "string") {
        const owned = this.peerClients.get(origin) ?? new Set<number>()
        for (const client of added) owned.add(client)
        for (const client of removed) owned.delete(client)
        this.peerClients.set(origin, owned)
      }
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, MESSAGE.awareness)
      encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed))
      const message = encoding.toUint8Array(encoder)
      for (const peer of this.peers.values()) peer.send(message)
    })
  }

  get version(): number { return this.head.version }
  get revision(): string { return this.head.revision }
  get peerCount(): number { return this.peers.size }
  get currentStatus(): RoomStatus { return this.status }
  get storedDocument(): UnderleafDocument { return this.head.document }

  /** Encoded working state, for hosts that persist it across restarts. */
  encodeState(): Uint8Array { return Y.encodeStateAsUpdate(this.ydoc) }

  /** The current live document if it is valid, else the last stored one. */
  async currentDocument(): Promise<UnderleafDocument> { return (await this.validLive()).document }

  join(peer: RoomPeer): void {
    this.peers.set(peer.id, peer)
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, MESSAGE.sync)
    syncProtocol.writeSyncStep1(encoder, this.ydoc)
    peer.send(encoding.toUint8Array(encoder))
    const states = [...this.awareness.getStates().keys()]
    if (states.length > 0) {
      const awareness = encoding.createEncoder()
      encoding.writeVarUint(awareness, MESSAGE.awareness)
      encoding.writeVarUint8Array(awareness, awarenessProtocol.encodeAwarenessUpdate(this.awareness, states))
      peer.send(encoding.toUint8Array(awareness))
    }
    if (peer.kind === "bridge") this.setStatus({ disk: "connected" })
    else peer.send(encodeJson(MESSAGE.status, this.status))
  }

  leave(peerId: string): Promise<void> {
    const peer = this.peers.get(peerId)
    this.peers.delete(peerId)
    const clients = [...(this.peerClients.get(peerId) ?? [])]
    this.peerClients.delete(peerId)
    if (clients.length > 0) awarenessProtocol.removeAwarenessStates(this.awareness, clients, null)
    if (peer?.kind === "bridge" && ![...this.peers.values()].some((other) => other.kind === "bridge")) this.setStatus({ disk: "disconnected" })
    return this.peers.size === 0 ? this.flush() : Promise.resolve()
  }

  receive(peerId: string, data: Uint8Array): void {
    const peer = this.peers.get(peerId)
    if (!peer) return
    const decoder = decoding.createDecoder(data)
    const kind = decoding.readVarUint(decoder)
    switch (kind) {
      case MESSAGE.sync: {
        // A viewer may ask for the document (sync step 1) but not change it.
        if (peer.readOnly && decoding.peekVarUint(decoder) !== syncProtocol.messageYjsSyncStep1) break
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, MESSAGE.sync)
        const origin: RoomOrigin = { kind: "person", userId: peer.userId, connectionId: peer.id }
        syncProtocol.readSyncMessage(decoder, encoder, this.ydoc, peer.kind === "bridge" ? { ...origin, kind: "person" } : origin)
        if (encoding.length(encoder) > 1) peer.send(encoding.toUint8Array(encoder))
        break
      }
      case MESSAGE.awareness:
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), peer.id)
        break
      case MESSAGE.external:
        if (peer.kind === "bridge") void this.applyExternal(decodeJson<unknown>(decoder))
        break
    }
  }

  /** Save now, waiting for any queued save. */
  flush(): Promise<void> {
    this.cancelTimer()
    return this.enqueue(() => this.saveSnapshot())
  }

  /**
   * Merge a document that changed outside the room (a file on disk, a write
   * that bypassed the room). Blocks someone changed live since the last
   * snapshot keep their live content and are reported as conflicts.
   */
  applyExternal(raw: unknown): Promise<{ conflicts: string[] } | { invalid: string }> {
    return this.enqueue(async () => {
      const parsed = validateDocument(raw)
      if (!parsed.ok) {
        this.setStatus({ save: "error", message: `The file on disk is not a valid document: ${parsed.message}` })
        return { invalid: parsed.message }
      }
      const outcome = this.mergeOver(this.head.document, parsed.document, { kind: "external" })
      if (outcome.conflicts.length > 0) this.setStatus({ conflicts: outcome.conflicts })
      this.markDirty()
      return { conflicts: outcome.conflicts }
    })
  }

  private async validLive(): Promise<{ document: UnderleafDocument; revision: string }> {
    const live = validateDocument(readDocument(this.ydoc, this.head.document, metadataOf(this.head.document), this.head.document.updatedAt))
    if (!live.ok) return { document: this.head.document, revision: this.head.revision }
    return { document: live.document, revision: await documentRevision(live.document) }
  }

  private mergeOver(base: UnderleafDocument, incoming: UnderleafDocument, origin: RoomOrigin): { conflicts: string[] } {
    const input = { base: base.content, target: incoming.content as unknown[], baseMetadata: metadataOf(base), targetMetadata: metadataOf(incoming) }
    let outcome = applyBlockChange(this.ydoc, input, origin)
    if (outcome.ok) return { conflicts: [] }
    const conflicts = new Set(outcome.conflictBlockIds)
    // Treat conflicting blocks as unchanged so their live content is kept,
    // and apply everything else from the incoming version.
    const idOf = (block: unknown) => (block as { id?: string }).id
    const target = (incoming.content as unknown[]).map((block) => {
      const id = idOf(block)
      return id && conflicts.has(id) ? base.content.find((candidate) => idOf(candidate) === id) ?? block : block
    })
    base.content.forEach((block, index) => {
      const id = idOf(block)
      if (!id || !conflicts.has(id) || target.some((candidate) => idOf(candidate) === id)) return
      const previous = base.content.slice(0, index).map(idOf).reverse().find((candidate) => target.some((item) => idOf(item) === candidate))
      target.splice(previous ? target.findIndex((item) => idOf(item) === previous) + 1 : 0, 0, block)
    })
    const metadata = outcome.metadataConflict ? {} : { baseMetadata: input.baseMetadata, targetMetadata: input.targetMetadata }
    outcome = applyBlockChange(this.ydoc, { base: base.content, target, ...metadata }, origin)
    return { conflicts: outcome.ok ? [...conflicts] : [...conflicts, ...outcome.conflictBlockIds] }
  }

  private async saveSnapshot(): Promise<void> {
    if (!this.dirty) return
    repairDuplicateIds(this.ydoc, { kind: "system" })
    const candidate = readDocument(this.ydoc, this.head.document, metadataOf(this.head.document), this.now())
    const validated = validateDocument(candidate)
    if (!validated.ok) {
      this.setStatus({ save: "invalid", message: validated.message, blockId: invalidBlockId(candidate, validated.path) })
      return
    }
    const document = validated.document
    if (canonicalJson({ ...document, updatedAt: "" }) === canonicalJson({ ...this.head.document, updatedAt: "" })) {
      this.dirty = false
      this.setStatus({ save: "saved", message: undefined, blockId: undefined })
      return
    }
    this.dirty = false
    this.setStatus({ save: "saving", message: undefined, blockId: undefined })
    const revision = await documentRevision(document)

    const bridges = [...this.peers.values()].filter((peer) => peer.kind === "bridge")
    if (bridges.length === 0) {
      this.dirty = true
      this.setStatus({ save: "offline", message: "Not saving to disk: the file bridge is disconnected." })
      return
    }
    const message = encodeJson(MESSAGE.snapshot, document)
    for (const bridge of bridges) bridge.send(message)
    this.accept(document, revision, this.head.version + 1)
  }

  /** The file bridge could not write the last snapshot: show it, rather than "saved", until a write succeeds. */
  reportSaveError(message: string): void {
    this.setStatus({ save: "error", message })
  }

  private accept(document: UnderleafDocument, revision: string, version: number): void {
    this.head = { document, revision, version }
    this.setStatus({ save: this.dirty ? "unsaved" : "saved", version, revision })
  }

  private markDirty(): void {
    this.dirty = true
    if (this.status.save === "saved") this.setStatus({ save: "unsaved" })
    this.schedule()
  }

  private schedule(): void {
    this.cancelTimer()
    const set = this.options.setTimer ?? ((callback, ms) => setTimeout(callback, ms))
    this.timer = set(() => { this.timer = undefined; void this.flush() }, this.options.snapshotDelayMs ?? 1500)
  }

  private cancelTimer(): void {
    if (this.timer === undefined) return
    const clear = this.options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
    clear(this.timer)
    this.timer = undefined
  }

  private setStatus(patch: Partial<RoomStatus> & { save?: SaveState }): void {
    const next: RoomStatus = { ...this.status, ...patch }
    for (const key of Object.keys(next) as (keyof RoomStatus)[]) if (next[key] === undefined) delete next[key]
    this.status = next
    const message = encodeJson(MESSAGE.status, this.status)
    for (const peer of this.peers.values()) if (peer.kind === "person") peer.send(message)
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => undefined)
    return run
  }
}
