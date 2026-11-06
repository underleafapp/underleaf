import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import { createDocumentOperationService } from "@underleaf/application-core/operations"
import type { CommitMutationRequest, MutationReceipt } from "@underleaf/application-core/documents"
import { documentRevision } from "@underleaf/document-core/digest"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { RoomConnection, type RoomSocket } from "./client"
import { contentRoot, readContent } from "./document"
import type { RoomStatus } from "./protocol"
import { LiveRoom, type RoomStorage } from "./room"
import { sampleDocument } from "./test-fixtures"

type Block = { id: string; children: { text: string }[] }
const target = { kind: "cloud" as const, profile: "personal", documentId: "doc-1" }
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

class MemoryStorage implements RoomStorage {
  saves: UnderleafDocument[] = []
  receipts = new Map<string, MutationReceipt>()
  constructor(public document: UnderleafDocument, public version = 1) {}
  async save(request: { document: UnderleafDocument; expectedVersion: number }) {
    if (request.expectedVersion !== this.version) return { kind: "conflict" as const }
    this.document = request.document
    this.saves.push(request.document)
    return { kind: "saved" as const, version: ++this.version }
  }
  async load() { return { document: this.document, version: this.version } }
  async commitAgentWrite(request: CommitMutationRequest) {
    if (request.expectedRevision.serverVersion !== this.version) return { kind: "conflict" as const, currentRevision: "x", currentServerVersion: this.version }
    this.document = request.document
    this.version++
    const receipt: MutationReceipt = { operationId: request.operationId, requestHash: request.requestHash, recordedAt: "now", result: { ...request.preparedResult, persisted: true, writeKnown: true, serverVersion: this.version } }
    this.receipts.set(request.operationId, receipt)
    return { kind: "committed" as const, receipt }
  }
  async findReceipt(_target: unknown, operationId: string) { return this.receipts.get(operationId) ?? null }
}

/** Connect a client to the room through an in-memory socket. */
function connect(room: LiveRoom, id: string, kind: "person" | "bridge" = "person", extra: Partial<ConstructorParameters<typeof RoomConnection>[0]> = {}, readOnly = false) {
  const ydoc = new Y.Doc()
  const statuses: RoomStatus[] = []
  const snapshots: unknown[] = []
  const socket: RoomSocket = {
    readyState: 1,
    send: (data) => queueMicrotask(() => room.receive(id, data)),
    close: () => { void room.leave(id) },
    onopen: null, onmessage: null, onclose: null, onerror: null,
  }
  const connection = new RoomConnection({
    ydoc,
    connect: () => {
      queueMicrotask(() => {
        room.join({ id, kind, userId: "user-1", readOnly, send: (data) => queueMicrotask(() => socket.onmessage?.({ data })) })
        socket.onopen?.({})
      })
      return socket
    },
    onStatus: (status) => statuses.push(status),
    onSnapshot: (document) => snapshots.push(document),
    reconnect: false,
    ...extra,
  })
  return { ydoc, connection, statuses, snapshots }
}

async function settle(times = 6) { for (let index = 0; index < times; index++) await tick() }

function paragraph(ydoc: Y.Doc, index: number): Y.XmlText {
  return (contentRoot(ydoc).toDelta() as { insert: Y.XmlText }[])[index]!.insert
}

async function createRoom(storage = new MemoryStorage(sampleDocument())) {
  const room = await LiveRoom.create({ document: storage.document, version: storage.version, persistence: "storage", storage, setTimer: () => 0, clearTimer: () => undefined })
  return { room, storage }
}

describe("LiveRoom", () => {
  it("syncs clients, merges their edits and saves one validated snapshot", async () => {
    const { room, storage } = await createRoom()
    const alice = connect(room, "alice")
    const bob = connect(room, "bob")
    await settle()
    expect(readContent(alice.ydoc)).toEqual(sampleDocument().content)

    paragraph(alice.ydoc, 1).insert(0, "A ")
    paragraph(bob.ydoc, 2).insert(0, "B ")
    await settle()
    expect(readContent(alice.ydoc)).toEqual(readContent(bob.ydoc))

    await room.flush()
    expect(storage.saves).toHaveLength(1)
    const saved = storage.saves[0]!.content as unknown as Block[]
    expect(saved[1]!.children[0]!.text).toBe("A Hello ")
    expect(saved[2]!.children[0]!.text).toBe("B Second paragraph")
    await settle()
    expect(alice.statuses.at(-1)).toMatchObject({ save: "saved", version: 2 })
  })

  it("sends a viewer the document and everyone's edits, but ignores the viewer's own", async () => {
    const { room, storage } = await createRoom()
    const alice = connect(room, "alice")
    const viewer = connect(room, "viewer", "person", {}, true)
    await settle()
    expect(readContent(viewer.ydoc)).toEqual(sampleDocument().content)

    paragraph(viewer.ydoc, 1).insert(0, "Viewer ")
    paragraph(alice.ydoc, 2).insert(0, "Alice ")
    await settle()
    expect((readContent(alice.ydoc)[1] as unknown as Block).children[0]!.text).toBe("Hello ")
    expect((readContent(viewer.ydoc)[2] as unknown as Block).children[0]!.text).toBe("Alice Second paragraph")

    await room.flush()
    const saved = storage.saves.at(-1)!.content as unknown as Block[]
    expect(saved[1]!.children[0]!.text).toBe("Hello ")
    expect(saved[2]!.children[0]!.text).toBe("Alice Second paragraph")
  })

  it("applies agent operations as live changes with a durable receipt", async () => {
    const { room, storage } = await createRoom()
    const alice = connect(room, "alice")
    await settle()
    const service = createDocumentOperationService({ repository: room.agentRepository(target) })
    const revision = await documentRevision(sampleDocument())

    // Alice edits one paragraph; the agent, still on the old revision, edits another.
    paragraph(alice.ydoc, 1).insert(0, "Alice ")
    await settle()
    const result = await service.apply({
      apiVersion: 1, operationId: "op-1", target, expectedRevision: { revision, serverVersion: 1 },
      operations: [{ name: "replaceNode", args: { nodeId: "p2", node: { id: "p2", type: "p", children: [{ text: "Agent paragraph" }] } } }],
    }, { source: "mcp" })
    // Alice's pending edit is saved as its own version first, so history can
    // roll back the agent's change without dropping hers.
    expect(result).toMatchObject({ ok: true, writeKnown: true, serverVersion: 3 })
    expect(storage.saves).toHaveLength(1)
    expect((storage.saves[0]!.content as unknown as Block[])[1]!.children[0]!.text).toBe("Alice Hello ")
    expect((storage.saves[0]!.content as unknown as Block[])[2]!.children).not.toEqual([{ text: "Agent paragraph" }])
    await settle()
    const live = readContent(alice.ydoc) as Block[]
    expect(live[1]!.children[0]!.text).toBe("Alice Hello ")
    expect(live[2]!.children).toEqual([{ text: "Agent paragraph" }])
    expect(storage.receipts.get("op-1")?.result.revision).toBe(await documentRevision(storage.document))

    // A retry replays the receipt instead of applying twice.
    const replay = await service.apply({
      apiVersion: 1, operationId: "op-1", target, expectedRevision: { revision, serverVersion: 1 },
      operations: [{ name: "replaceNode", args: { nodeId: "p2", node: { id: "p2", type: "p", children: [{ text: "Agent paragraph" }] } } }],
    }, { source: "mcp" })
    expect(replay).toMatchObject({ ok: true, revision: result.ok ? result.revision : "" })
  })

  it("rejects an agent write to a block a person changed since the agent read it", async () => {
    const { room } = await createRoom()
    const alice = connect(room, "alice")
    await settle()
    const service = createDocumentOperationService({ repository: room.agentRepository(target) })
    const revision = await documentRevision(sampleDocument())
    paragraph(alice.ydoc, 2).insert(0, "Alice ")
    await settle()
    const result = await service.apply({
      apiVersion: 1, operationId: "op-2", target, expectedRevision: { revision, serverVersion: 1 },
      operations: [{ name: "replaceNode", args: { nodeId: "p2", node: { id: "p2", type: "p", children: [{ text: "Agent" }] } } }],
    }, { source: "mcp" })
    expect(result).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } })
    expect((readContent(room.ydoc) as Block[])[2]!.children[0]!.text).toBe("Alice Second paragraph")
  })

  it("rejects an unknown revision", async () => {
    const { room } = await createRoom()
    const service = createDocumentOperationService({ repository: room.agentRepository(target) })
    const result = await service.apply({
      apiVersion: 1, operationId: "op-3", target, expectedRevision: { revision: "sha256:unknown", serverVersion: 1 },
      operations: [{ name: "replaceNode", args: { nodeId: "p2", node: { id: "p2", type: "p", children: [{ text: "Agent" }] } } }],
    }, { source: "mcp" })
    expect(result).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } })
  })

  it("keeps the last valid version and reports the broken block", async () => {
    const { room, storage } = await createRoom()
    const alice = connect(room, "alice")
    await settle()
    // A table row may only contain cells; a paragraph there is invalid V2.
    const row = (paragraph(alice.ydoc, 3).toDelta() as { insert: Y.XmlText }[])[0]!.insert
    row.insert(0, "loose text")
    await settle()
    await room.flush()
    await settle()
    expect(storage.saves).toHaveLength(0)
    expect(alice.statuses.at(-1)).toMatchObject({ save: "invalid", blockId: "t1" })
  })

  it("merges a save that bypassed the room and then saves", async () => {
    const { room, storage } = await createRoom()
    const alice = connect(room, "alice")
    await settle()
    paragraph(alice.ydoc, 1).insert(0, "Live ")
    await settle()
    // An old client saves the document directly.
    const outside = sampleDocument()
    ;(outside.content[2] as unknown as Block).children = [{ text: "Outside" }]
    storage.document = outside
    storage.version = 5
    await room.flush()
    const saved = storage.saves.at(-1)!.content as unknown as Block[]
    expect(saved[1]!.children[0]!.text).toBe("Live Hello ")
    expect(saved[2]!.children).toEqual([{ text: "Outside" }])
    expect(storage.version).toBe(6)
  })
})

describe("LiveRoom file sessions", () => {
  it("sends snapshots to the bridge and merges changes from disk", async () => {
    const document = sampleDocument()
    const room = await LiveRoom.create({ document, version: 0, persistence: "bridge", setTimer: () => 0, clearTimer: () => undefined })
    const alice = connect(room, "alice")
    await settle()
    paragraph(alice.ydoc, 1).insert(0, "X ")
    await settle()
    await room.flush()
    await settle()
    expect(alice.statuses.at(-1)).toMatchObject({ save: "offline", disk: "disconnected" })

    const bridge = connect(room, "bridge", "bridge")
    await settle()
    await room.flush()
    await settle()
    expect(bridge.snapshots).toHaveLength(1)
    expect(((bridge.snapshots[0] as UnderleafDocument).content[1] as unknown as Block).children[0]!.text).toBe("X Hello ")

    const onDisk = bridge.snapshots[0] as UnderleafDocument
    ;(onDisk.content[2] as unknown as Block).children = [{ text: "git checkout" }]
    bridge.connection.sendExternal(onDisk)
    await settle(10)
    expect((readContent(alice.ydoc) as Block[])[2]!.children).toEqual([{ text: "git checkout" }])
  })
})
