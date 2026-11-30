import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { RoomConnection, type RoomSocket } from "./client"
import { contentRoot, readContent } from "./document"
import type { RoomStatus } from "./protocol"
import { LiveRoom } from "./room"
import { sampleDocument } from "./test-fixtures"

type Block = { id: string; children: { text: string }[] }
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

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

/** A room with a file bridge connected; the bridge's snapshots are the saves. */
async function createRoom() {
  const room = await LiveRoom.create({ document: sampleDocument(), version: 1, setTimer: () => 0, clearTimer: () => undefined })
  const bridge = connect(room, "bridge", "bridge")
  return { room, saves: bridge.snapshots as UnderleafDocument[] }
}

describe("LiveRoom", () => {
  it("syncs clients, merges their edits and saves one validated snapshot", async () => {
    const { room, saves } = await createRoom()
    const alice = connect(room, "alice")
    const bob = connect(room, "bob")
    await settle()
    expect(readContent(alice.ydoc)).toEqual(sampleDocument().content)

    paragraph(alice.ydoc, 1).insert(0, "A ")
    paragraph(bob.ydoc, 2).insert(0, "B ")
    await settle()
    expect(readContent(alice.ydoc)).toEqual(readContent(bob.ydoc))

    await room.flush()
    await settle()
    expect(saves).toHaveLength(1)
    const saved = saves[0]!.content as unknown as Block[]
    expect(saved[1]!.children[0]!.text).toBe("A Hello ")
    expect(saved[2]!.children[0]!.text).toBe("B Second paragraph")
    await settle()
    expect(alice.statuses.at(-1)).toMatchObject({ save: "saved", version: 2 })
  })

  it("sends a viewer the document and everyone's edits, but ignores the viewer's own", async () => {
    const { room, saves } = await createRoom()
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
    await settle()
    const saved = saves.at(-1)!.content as unknown as Block[]
    expect(saved[1]!.children[0]!.text).toBe("Hello ")
    expect(saved[2]!.children[0]!.text).toBe("Alice Second paragraph")
  })

  it("keeps the last valid version and reports the broken block", async () => {
    const { room, saves } = await createRoom()
    const alice = connect(room, "alice")
    await settle()
    // A table row may only contain cells; a paragraph there is invalid V2.
    const row = (paragraph(alice.ydoc, 3).toDelta() as { insert: Y.XmlText }[])[0]!.insert
    row.insert(0, "loose text")
    await settle()
    await room.flush()
    await settle()
    expect(saves).toHaveLength(0)
    expect(alice.statuses.at(-1)).toMatchObject({ save: "invalid", blockId: "t1" })
  })

})

describe("LiveRoom file sessions", () => {
  it("sends snapshots to the bridge and merges changes from disk", async () => {
    const document = sampleDocument()
    const room = await LiveRoom.create({ document, version: 0, setTimer: () => 0, clearTimer: () => undefined })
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

  it("shows a failed disk write to the editor instead of saved", async () => {
    const room = await LiveRoom.create({ document: sampleDocument(), version: 0, persistence: "bridge" })
    room.reportSaveError("The file could not be written: ENOSPC")
    expect(room.currentStatus).toMatchObject({ save: "error", message: "The file could not be written: ENOSPC" })
  })
})

describe("merging a file the agent rewrote", () => {
  it("takes the file's version of a block that starts with an inline reference, not the stale live copy", async () => {
    // The file stores an empty text leaf before an inline ref; the Yjs copy drops it. Opening the room
    // must not make that block look edited live, or the next outside write to it is thrown away.
    const ref = (target: string) => ({ id: `r-${target}`, type: "ref", target, children: [{ text: "" }] })
    const document = sampleDocument({ content: [
      { id: "h1", type: "h1", children: [{ text: "Title" }] },
      { id: "p1", type: "p", children: [{ text: "" }, ref("tab-a"), { text: " shows the result." }] },
    ] as UnderleafDocument["content"] })
    const room = await LiveRoom.create({ document, version: 0, persistence: "bridge", setTimer: () => 0, clearTimer: () => undefined })
    const bridge = connect(room, "bridge", "bridge")
    await settle()
    const rewritten = structuredClone(document)
    ;(rewritten.content[1] as unknown as { children: unknown[] }).children = [{ text: "" }, ref("fig-b"), { text: " shows the new result." }]
    const outcome = await room.applyExternal(rewritten)
    expect(outcome).toEqual({ conflicts: [] })
    await room.flush()
    await settle()
    const saved = (bridge.snapshots.at(-1) ?? rewritten) as UnderleafDocument
    expect(JSON.stringify(saved.content[1])).toContain("fig-b")
    expect(JSON.stringify(saved.content[1])).toContain("shows the new result.")
  })
})
