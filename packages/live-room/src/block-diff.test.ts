import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import { slateNodesToInsertDelta } from "@slate-yjs/core"
import { contentRoot, createDocumentYDoc, readContent, readMetadata } from "./document"
import { applyBlockChange } from "./block-diff"
import { repairDuplicateIds } from "./id-repair"
import { sampleDocument } from "./test-fixtures"

type Block = { id: string; type: string; children: { text: string; bold?: boolean }[] }

function replica(ydoc: Y.Doc): Y.Doc {
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc))
  return copy
}

function sync(left: Y.Doc, right: Y.Doc): void {
  Y.applyUpdate(right, Y.encodeStateAsUpdate(left, Y.encodeStateVector(right)))
  Y.applyUpdate(left, Y.encodeStateAsUpdate(right, Y.encodeStateVector(left)))
}

function paragraph(ydoc: Y.Doc, index: number): Y.XmlText {
  return (contentRoot(ydoc).toDelta() as { insert: Y.XmlText }[])[index]!.insert
}

describe("applyBlockChange", () => {
  it("edits only the changed span so concurrent typing in the same paragraph survives", () => {
    const document = sampleDocument()
    const room = createDocumentYDoc(document)
    const person = replica(room)

    // The person types at the end of the paragraph while the agent rewrites its start.
    paragraph(person, 2).insert("Second paragraph".length, " (typed)")
    const base = document.content as unknown as Block[]
    const target = base.map((block) => block.id === "p2" ? { ...block, children: [{ text: "Final paragraph" }] } : block)
    expect(applyBlockChange(room, { base, target }, "agent")).toMatchObject({ ok: true, changedBlockIds: ["p2"] })

    sync(room, person)
    const merged = readContent(room) as Block[]
    expect(merged[2]!.children).toEqual([{ text: "Final paragraph (typed)" }])
    expect(readContent(person)).toEqual(merged)
  })

  it("keeps marks when editing a formatted paragraph", () => {
    const document = sampleDocument()
    const room = createDocumentYDoc(document)
    const base = document.content as unknown as Block[]
    const target = base.map((block) => block.id === "p1" ? { ...block, children: [{ text: "Goodbye " }, { text: "world", bold: true }] } : block)
    expect(applyBlockChange(room, { base, target }, "agent").ok).toBe(true)
    expect((readContent(room) as Block[])[1]!.children).toEqual([{ text: "Goodbye " }, { text: "world", bold: true }])
  })

  it("inserts, removes, moves and replaces structured blocks", () => {
    const document = sampleDocument()
    const room = createDocumentYDoc(document)
    const base = document.content as unknown as Block[]
    const [h1, p1, p2, table, equation, image] = base
    const newBlock = { id: "new", type: "p", children: [{ text: "Inserted" }] }
    const changedEquation = { ...equation, texExpression: "e=mc^2" }
    const target = [h1, newBlock, p2, p1, table, changedEquation]
    void image
    expect(applyBlockChange(room, { base, target }, "agent").ok).toBe(true)
    expect(readContent(room)).toEqual(target)
  })

  it("reports a conflict and changes nothing when a touched block changed live", () => {
    const document = sampleDocument()
    const room = createDocumentYDoc(document)
    paragraph(room, 2).insert(0, "Edited ")
    const before = readContent(room)
    const base = document.content as unknown as Block[]
    const target = base.map((block) => block.id === "p2" ? { ...block, children: [{ text: "Agent text" }] } : block)
    expect(applyBlockChange(room, { base, target }, "agent")).toEqual({ ok: false, conflictBlockIds: ["p2"], metadataConflict: false })
    expect(readContent(room)).toEqual(before)
  })

  it("applies untouched blocks even when other blocks changed live", () => {
    const document = sampleDocument()
    const room = createDocumentYDoc(document)
    paragraph(room, 2).insert(0, "Edited ")
    const base = document.content as unknown as Block[]
    const target = base.map((block) => block.id === "p1" ? { ...block, children: [{ text: "Agent" }] } : block)
    expect(applyBlockChange(room, { base, target }, "agent").ok).toBe(true)
    const content = readContent(room) as Block[]
    expect(content[1]!.children).toEqual([{ text: "Agent" }])
    expect(content[2]!.children).toEqual([{ text: "Edited Second paragraph" }])
  })

  it("updates metadata and detects metadata conflicts", () => {
    const document = sampleDocument()
    const room = createDocumentYDoc(document)
    const metadata = { title: document.title, publishing: document.publishing, variables: document.variables }
    expect(applyBlockChange(room, { base: document.content, target: document.content, baseMetadata: metadata, targetMetadata: { ...metadata, title: "Renamed" } }, "agent").ok).toBe(true)
    expect(readMetadata(room, metadata).title).toBe("Renamed")
    expect(applyBlockChange(room, { base: document.content, target: document.content, baseMetadata: metadata, targetMetadata: { ...metadata, title: "Other" } }, "agent")).toMatchObject({ ok: false, metadataConflict: true })
  })

  it("undoes exactly one agent transaction with an origin-scoped undo manager", () => {
    const document = sampleDocument()
    const room = createDocumentYDoc(document)
    const origin = { kind: "agent", operationId: "op-1" }
    const undo = new Y.UndoManager([contentRoot(room)], { trackedOrigins: new Set([origin]) })
    const base = document.content as unknown as Block[]
    const target = base.map((block) => block.id === "p1" ? { ...block, children: [{ text: "Agent" }] } : block)
    applyBlockChange(room, { base, target }, origin)
    paragraph(room, 2).insert(0, "Person ")
    undo.undo()
    const content = readContent(room) as Block[]
    expect(content[1]!.children).toEqual(base[1]!.children)
    expect(content[2]!.children).toEqual([{ text: "Person Second paragraph" }])
  })
})

describe("repairDuplicateIds", () => {
  it("keeps the first id and renames later copies deterministically", () => {
    const document = sampleDocument()
    const room = createDocumentYDoc(document)
    const person = replica(room)
    contentRoot(person).applyDelta([{ retain: 2 }, ...slateNodesToInsertDelta([{ id: "p1", type: "p", children: [{ text: "pasted" }] } as never])], { sanitize: false })
    sync(room, person)
    const renames = repairDuplicateIds(room, "system")
    expect(renames).toHaveLength(1)
    expect(renames[0]!.from).toBe("p1")
    const ids = (readContent(room) as Block[]).map((block) => block.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids[1]).toBe("p1")
    const again = replica(person)
    expect(repairDuplicateIds(again, "system")).toEqual(renames)
  })

  it("gives a top-level block added without an id one, so the room can still save", () => {
    const room = createDocumentYDoc(sampleDocument())
    const count = readContent(room).length
    contentRoot(room).applyDelta([{ retain: count }, ...slateNodesToInsertDelta([{ type: "p", children: [{ text: "" }] } as never])], { sanitize: false })
    const renames = repairDuplicateIds(room, "system")
    expect(renames).toHaveLength(1)
    expect(renames[0]!.from).toBe("")
    const last = (readContent(room) as Block[]).at(-1)!
    expect(last.id).toBe(renames[0]!.to)
  })
})
