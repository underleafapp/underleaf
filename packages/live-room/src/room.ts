import * as Y from "yjs"
import * as encoding from "lib0/encoding"
import * as decoding from "lib0/decoding"
import * as syncProtocol from "y-protocols/sync"
import * as awarenessProtocol from "y-protocols/awareness"
import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import type {
  CommitMutationOutcome,
  CommitMutationRequest,
  DocumentRepository,
  MutationReceipt,
  RepositoryReadOutcome,
} from "@underleaf/application-core/documents"
import { canonicalJson, documentRevision } from "@underleaf/document-core/digest"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { applyBlockChange } from "./block-diff"
import { contentRoot, createDocumentYDoc, readDocument, validateDocument, type DocumentMetadata } from "./document"
import { repairDuplicateIds } from "./id-repair"
import { MESSAGE, decodeJson, encodeJson, type RoomStatus, type SaveState } from "./protocol"

export type RoomOrigin =
  | { kind: "person"; userId: string; connectionId: string }
  | { kind: "agent"; operationId: string; actorId?: string }
  | { kind: "external" }
  | { kind: "system" }

export type SaveOutcome =
  | { kind: "saved"; version: number }
  | { kind: "conflict" }
  | { kind: "failed"; message: string }

/** Where a room's validated snapshots go. */
export interface RoomStorage {
  save(request: { document: UnderleafDocument; expectedVersion: number; mutationId: string }): Promise<SaveOutcome>
  /** The latest stored document, used to merge in writes that bypassed the room. */
  load(): Promise<{ document: UnderleafDocument; version: number } | null>
  /** Persist an agent write and its receipt atomically. */
  commitAgentWrite(request: CommitMutationRequest): Promise<CommitMutationOutcome>
  findReceipt(target: DocumentTarget, operationId: string): Promise<MutationReceipt | null>
}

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
  /**
   * `storage` saves through RoomStorage (cloud documents). `bridge` sends each
   * snapshot to connected file bridges (local-file sessions).
   */
  persistence: "storage" | "bridge"
  storage?: RoomStorage
  /** Working Yjs state saved by an earlier instance of this room, based on `document`. */
  state?: Uint8Array
  now?: () => string
  snapshotDelayMs?: number
  newMutationId?: () => string
  setTimer?: (callback: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

interface RevisionState { content: unknown[]; metadata: DocumentMetadata }

const REVISION_HISTORY = 64
const metadataOf = (document: UnderleafDocument): DocumentMetadata => ({ title: document.title, publishing: document.publishing, variables: document.variables })

function invalidBlockId(document: UnderleafDocument, path: (string | number)[]): string | undefined {
  if (path[0] !== "content" || typeof path[1] !== "number") return undefined
  const block = document.content[path[1]] as { id?: unknown } | undefined
  return typeof block?.id === "string" ? block.id : undefined
}

/**
 * The single authority for one open document: it holds the shared Y.Doc,
 * relays updates and presence, applies agent writes as attributed
 * transactions, and saves validated V2 snapshots. It has no transport.
 */
export class LiveRoom {
  readonly ydoc: Y.Doc
  readonly awareness: awarenessProtocol.Awareness
  private readonly peers = new Map<string, RoomPeer>()
  private readonly peerClients = new Map<string, Set<number>>()
  private readonly revisions = new Map<string, RevisionState>()
  private head: { document: UnderleafDocument; revision: string; version: number }
  private status: RoomStatus
  private timer: unknown
  private dirty = false
  private queue: Promise<unknown> = Promise.resolve()
  private readonly now: () => string
  private readonly newMutationId: () => string

  static async create(options: LiveRoomOptions): Promise<LiveRoom> {
    return new LiveRoom(options, await documentRevision(options.document))
  }

  private constructor(private readonly options: LiveRoomOptions, revision: string) {
    if (options.persistence === "storage" && !options.storage) throw new Error("A storage-backed room needs RoomStorage.")
    this.now = options.now ?? (() => new Date().toISOString())
    this.newMutationId = options.newMutationId ?? (() => `live-${crypto.randomUUID()}`)
    if (options.state) {
      this.ydoc = new Y.Doc()
      Y.applyUpdate(this.ydoc, options.state)
    } else this.ydoc = createDocumentYDoc(options.document)
    this.awareness = new awarenessProtocol.Awareness(this.ydoc)
    this.awareness.setLocalState(null)
    this.head = { document: options.document, revision, version: options.version }
    this.dirty = options.state !== undefined
    this.remember(revision, options.document)
    this.status = { save: "saved", version: options.version, revision, ...(options.persistence === "bridge" ? { disk: "disconnected" as const } : {}) }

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

  /**
   * Adopt a stored version that was written without this room (an old client
   * or a fallback save) by merging it into the live state.
   */
  adoptStored(latest: { document: UnderleafDocument; version: number }): Promise<void> {
    return this.enqueue(async () => {
      if (latest.version <= this.head.version) return
      this.mergeOver(this.head.document, latest.document, { kind: "external" })
      const revision = await documentRevision(latest.document)
      this.head = { document: latest.document, revision, version: latest.version }
      this.remember(revision, latest.document)
      this.setStatus({ version: latest.version, revision })
    })
  }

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

  /** A DocumentRepository whose writes land in this room. One instance serves one request. */
  agentRepository(target: Extract<DocumentTarget, { kind: "cloud" }>): DocumentRepository & {
    acceptsExpectation(expected: RevisionExpectation): boolean
  } {
    let base: { document: UnderleafDocument; revision: string } | undefined
    const sameTarget = (other: DocumentTarget) => other.kind === "cloud" && other.documentId === target.documentId
    return {
      read: async (requested): Promise<RepositoryReadOutcome> => {
        if (!sameTarget(requested)) return { kind: "not-found" }
        base = await this.validLive()
        return { kind: "found", snapshot: { target, document: base.document, revision: base.revision, serverVersion: this.head.version, writable: true } }
      },
      findMutationReceipt: (requested, operationId) => this.options.storage?.findReceipt(requested, operationId) ?? Promise.resolve(null),
      acceptsExpectation: (expected) => !!expected.revision && this.revisions.has(expected.revision),
      commitMutation: (request) => this.enqueue(() => this.commitAgentWrite(request, base)),
    }
  }

  private async commitAgentWrite(request: CommitMutationRequest, base: { document: UnderleafDocument; revision: string } | undefined): Promise<CommitMutationOutcome> {
    const storage = this.options.storage
    if (!storage || !base) return { kind: "unknown" }
    // Save people's pending live edits as their own version first, so version
    // history can roll back the agent's change without also dropping theirs.
    if (this.dirty && this.options.persistence !== "bridge") await this.saveSnapshot()
    const conflict = (): CommitMutationOutcome => ({ kind: "conflict", currentRevision: this.head.revision, currentServerVersion: this.head.version })
    // An agent that read an older revision may only touch blocks nobody changed since.
    const read = request.expectedRevision.revision ? this.revisions.get(request.expectedRevision.revision) : undefined
    if (request.expectedRevision.revision !== base.revision) {
      if (!read) return conflict()
      const readById = new Map(read.content.map((block) => [(block as { id?: string }).id, block]))
      const baseById = new Map(base.document.content.map((block) => [(block as { id?: string }).id, block]))
      const candidateById = new Map(request.document.content.map((block) => [(block as { id?: string }).id, block]))
      for (const id of new Set([...baseById.keys(), ...candidateById.keys()])) {
        if (canonicalJson(baseById.get(id)) === canonicalJson(candidateById.get(id))) continue
        if (canonicalJson(readById.get(id)) !== canonicalJson(baseById.get(id))) return conflict()
      }
    }

    const origin: RoomOrigin = { kind: "agent", operationId: request.operationId, ...(request.actor.principalId ? { actorId: request.actor.principalId } : {}) }
    const undo = new Y.UndoManager([contentRoot(this.ydoc), this.ydoc.getMap("meta")], { trackedOrigins: new Set([origin]), captureTimeout: 0 })
    try {
      if (request.applied) {
        const applied = applyBlockChange(this.ydoc, {
          base: base.document.content,
          target: request.document.content,
          baseMetadata: metadataOf(base.document),
          targetMetadata: metadataOf(request.document),
        }, origin)
        if (!applied.ok) return conflict()
      }
      repairDuplicateIds(this.ydoc, { kind: "system" })
      const merged = validateDocument(readDocument(this.ydoc, request.document, metadataOf(request.document), request.document.updatedAt))
      if (!merged.ok) {
        undo.undo()
        return conflict()
      }
      const revision = await documentRevision(merged.document)
      const outcome = await storage.commitAgentWrite({
        ...request,
        document: merged.document,
        expectedRevision: { revision: this.head.revision, serverVersion: this.head.version },
        preparedResult: { ...request.preparedResult, revision },
      })
      if (outcome.kind !== "committed") {
        if (outcome.kind === "conflict") undo.undo()
        return outcome
      }
      const version = outcome.receipt.result.serverVersion ?? this.head.version + 1
      this.head = { document: merged.document, revision, version }
      this.remember(revision, merged.document)
      this.dirty = false
      this.setStatus({ save: "saved", version, revision, message: undefined, blockId: undefined })
      return outcome
    } finally {
      undo.destroy()
    }
  }

  private async validLive(): Promise<{ document: UnderleafDocument; revision: string }> {
    const live = validateDocument(readDocument(this.ydoc, this.head.document, metadataOf(this.head.document), this.head.document.updatedAt))
    if (!live.ok) return { document: this.head.document, revision: this.head.revision }
    const revision = await documentRevision(live.document)
    this.remember(revision, live.document)
    return { document: live.document, revision }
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

    if (this.options.persistence === "bridge") {
      const bridges = [...this.peers.values()].filter((peer) => peer.kind === "bridge")
      if (bridges.length === 0) {
        this.dirty = true
        this.setStatus({ save: "offline", message: "Not saving to disk: the file bridge is disconnected." })
        return
      }
      const message = encodeJson(MESSAGE.snapshot, document)
      for (const bridge of bridges) bridge.send(message)
      this.accept(document, revision, this.head.version + 1)
      return
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      const outcome = await this.options.storage!.save({ document, expectedVersion: this.head.version, mutationId: this.newMutationId() })
      if (outcome.kind === "saved") {
        this.accept(document, revision, outcome.version)
        return
      }
      if (outcome.kind === "failed") break
      // Someone saved outside the room. Merge their version in, then retry.
      const latest = await this.options.storage!.load()
      if (!latest) break
      this.mergeOver(this.head.document, latest.document, { kind: "external" })
      const latestRevision = await documentRevision(latest.document)
      this.head = { document: latest.document, revision: latestRevision, version: latest.version }
      this.remember(latestRevision, latest.document)
      return this.saveSnapshot()
    }
    this.dirty = true
    this.setStatus({ save: "error", message: "The document could not be saved. Retrying shortly." })
    this.schedule()
  }

  private accept(document: UnderleafDocument, revision: string, version: number): void {
    this.head = { document, revision, version }
    this.remember(revision, document)
    this.setStatus({ save: this.dirty ? "unsaved" : "saved", version, revision })
  }

  private remember(revision: string, document: UnderleafDocument): void {
    this.revisions.delete(revision)
    this.revisions.set(revision, { content: document.content as unknown[], metadata: metadataOf(document) })
    while (this.revisions.size > REVISION_HISTORY) this.revisions.delete(this.revisions.keys().next().value!)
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
