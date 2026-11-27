import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import * as awarenessProtocol from "y-protocols/awareness"
import { createPlateEditor } from "platejs/react"
import { CursorEditor, YjsEditor, withCursors, withYHistory, withYjs } from "@slate-yjs/core"
import { contentRoot, createDocumentYDoc } from "@underleaf/live-room/document"
import { sampleDocument } from "@underleaf/live-room/test-fixtures"
import { cursorBoxes, remoteCursors, type CursorData } from "@/features/live/remote-cursors"
import { presenceColor } from "@/features/live/use-live-room"

type Editor = ReturnType<typeof createPlateEditor> & CursorEditor<CursorData>

/** Two people in one room: documents and awareness relayed both ways. */
function twoPeople() {
  const room = createDocumentYDoc(sampleDocument())
  const join = (data: CursorData) => {
    const ydoc = new Y.Doc()
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(room))
    const awareness = new awarenessProtocol.Awareness(ydoc)
    const editor = withCursors(
      withYHistory(withYjs(createPlateEditor({ value: [{ type: "p", children: [{ text: "" }] }] }) as never, contentRoot(ydoc), { autoConnect: false })),
      awareness,
      { data },
    ) as unknown as Editor
    YjsEditor.connect(editor as never)
    return { ydoc, awareness, editor }
  }
  const ada = join({ name: "Ada", color: "#db2777" })
  const ben = join({ name: "Ben", color: "#16a34a" })
  for (const [from, to] of [[ada, ben], [ben, ada]] as const) {
    from.ydoc.on("update", (update: Uint8Array) => Y.applyUpdate(to.ydoc, update, "remote"))
    from.awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
      awarenessProtocol.applyAwarenessUpdate(to.awareness, awarenessProtocol.encodeAwarenessUpdate(from.awareness, [...added, ...updated, ...removed]), "remote")
    })
  }
  return { ada, ben }
}

function fakeRect(top: number, left: number, width: number, height: number): DOMRect {
  return { top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect
}

function fakeRange(rects: DOMRect[], collapsed: boolean): Range {
  return { collapsed, getClientRects: () => rects, getBoundingClientRect: () => rects[0] ?? fakeRect(0, 0, 0, 0) } as unknown as Range
}

describe("teammate cursors", () => {
  it("shows a teammate's selection with their name and colour, and never your own", () => {
    const { ada, ben } = twoPeople()
    CursorEditor.sendCursorPosition(ada.editor, { anchor: { path: [1, 0], offset: 1 }, focus: { path: [1, 0], offset: 4 } })

    expect(remoteCursors(ada.editor)).toEqual([])
    const [cursor] = remoteCursors(ben.editor)
    expect(cursor).toMatchObject({ name: "Ada", color: "#db2777", range: { anchor: { path: [1, 0], offset: 1 }, focus: { path: [1, 0], offset: 4 } } })
  })

  it("keeps the cursor on the same text when someone types before it", async () => {
    const { ada, ben } = twoPeople()
    CursorEditor.sendCursorPosition(ada.editor, { anchor: { path: [1, 0], offset: 3 }, focus: { path: [1, 0], offset: 3 } })
    ben.editor.tf.insertText("Hey ", { at: { path: [1, 0], offset: 0 } })
    await Promise.resolve() // slate-yjs flushes local edits to Yjs in a microtask

    expect(remoteCursors(ben.editor)[0]!.range.focus).toEqual({ path: [1, 0], offset: 7 })
  })

  it("drops a cursor when the teammate leaves or clears their selection", () => {
    const { ada, ben } = twoPeople()
    CursorEditor.sendCursorPosition(ada.editor, { anchor: { path: [1, 0], offset: 0 }, focus: { path: [1, 0], offset: 0 } })
    expect(remoteCursors(ben.editor)).toHaveLength(1)
    CursorEditor.sendCursorPosition(ada.editor, null)
    expect(remoteCursors(ben.editor)).toHaveLength(0)
  })

  it("falls back to safe display values for malformed presence", () => {
    const { ada, ben } = twoPeople()
    CursorEditor.sendCursorData(ada.editor, { name: " ", color: "red;background:url(x)" })
    CursorEditor.sendCursorPosition(ada.editor, { anchor: { path: [1, 0], offset: 0 }, focus: { path: [1, 0], offset: 0 } })
    expect(remoteCursors(ben.editor)[0]).toMatchObject({ name: "Someone", color: "#2563eb" })
  })

  it("places carets and selection boxes relative to the overlay", () => {
    const range = { anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 5 } }
    const boxes = cursorBoxes(
      [{ clientId: 7, name: "Ada", color: "#db2777", range }],
      (target) => target.anchor.offset === target.focus.offset
        ? fakeRange([fakeRect(120, 90, 0, 18)], true)
        : fakeRange([fakeRect(120, 40, 50, 18), fakeRect(140, 40, 0, 18)], false),
      fakeRect(100, 20, 600, 800),
    )
    expect(boxes).toEqual([{
      clientId: 7, name: "Ada", color: "#db2777",
      caret: { top: 20, left: 70, width: 2, height: 18 },
      selection: [{ top: 20, left: 20, width: 50, height: 18 }],
    }])
  })

  it("skips cursors in blocks that are not rendered", () => {
    const range = { anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 0 } }
    expect(cursorBoxes([{ clientId: 1, name: "Ada", color: "#000", range }], () => undefined, fakeRect(0, 0, 10, 10))).toEqual([])
  })

  it("gives each account a stable colour, even for long ids", () => {
    const id = "user_".padEnd(200, "x")
    expect(presenceColor(id)).toMatch(/^#[0-9a-f]{6}$/)
    expect(presenceColor(id)).toBe(presenceColor(id))
  })
})
