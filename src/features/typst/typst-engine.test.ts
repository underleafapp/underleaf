import { describe, expect, it } from "vitest"
import type { Value } from "platejs"
import { stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import type { EngineBlock, PageMap, PageMapDelta } from "./protocol"
import { applyPageMapResponse, engineDocumentJson, type EngineDocument } from "./typst-engine"

const para = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })

function reference(document: EngineDocument): string {
  return JSON.stringify(
    { title: document.title, content: stripTransientEditorNodes(document.content), publishing: document.publishing, variables: document.variables },
    (_key, value: unknown) => {
      if (value && typeof value === "object" && (value as { type?: unknown }).type === "img") {
        const node = value as { id?: unknown }
        if (typeof node.id === "string") return { ...value, url: `ul-img:${node.id}` }
      }
      return value
    },
  )
}

describe("engineDocumentJson", () => {
  it("writes the same text as one stringify of the whole document", () => {
    const content = [
      para("a", "Héllo \"quoted\" 😀"),
      { id: "i", type: "img", url: "data:image/png;base64,AAAA", children: [{ text: "" }] },
      { id: "t", type: "slash_input", children: [{ text: "/" }] },
      { id: "l", type: "ul", children: [{ type: "li", children: [{ type: "p", children: [{ text: "x" }, { type: "slash_input", children: [{ text: "/h" }] }] }] }] },
    ] as unknown as Value
    const document: EngineDocument = { title: "T", content, publishing: { margin: 20 } as never, variables: [] }
    expect(engineDocumentJson(document)).toBe(reference(document))
  })

  it("follows an edit to one block and keeps the rest", () => {
    const a = para("a", "one")
    const b = para("b", "two")
    const before: EngineDocument = { title: "T", content: [a, b] as unknown as Value, publishing: {}, variables: [] }
    const first = engineDocumentJson(before)
    const edited: EngineDocument = { ...before, content: [a, para("b", "two!")] as unknown as Value }
    const second = engineDocumentJson(edited)
    expect(second).toBe(reference(edited))
    expect(second).not.toBe(first)
    expect(engineDocumentJson(before)).toBe(first)
  })
})

describe("applyPageMapResponse", () => {
  const block = (id: string, page: number, lines?: EngineBlock["lines"]): EngineBlock => ({
    id,
    page,
    top: 50,
    endPage: page,
    bottom: 90,
    ...(lines !== undefined ? { lines } : {}),
  })

  it("initializes on reset and defaults omitted lines arrays", () => {
    const delta = {
      reset: true,
      pageCount: 2,
      pageWidth: 595,
      pageHeight: 842,
      updated: [block("a", 1), block("b", 2)],
    } as PageMapDelta
    const map = applyPageMapResponse(undefined, delta)
    expect(map.pageCount).toBe(2)
    expect(map.blocks.map((b) => b.id)).toEqual(["a", "b"])
    expect(map.blocks[0]!.lines).toEqual([])
    expect(map.blocks[1]!.lines).toEqual([])
  })

  it("merges updated/removed blocks while keeping unchanged object references", () => {
    const b1: EngineBlock = { id: "b1", page: 1, top: 10, endPage: 1, bottom: 30, lines: [] }
    const b2: EngineBlock = { id: "b2", page: 1, top: 40, endPage: 1, bottom: 70, lines: [] }
    const b3: EngineBlock = { id: "b3", page: 2, top: 10, endPage: 2, bottom: 40, lines: [] }
    const prev: PageMap = { pageCount: 2, pageWidth: 595, pageHeight: 842, blocks: [b1, b2, b3], diagnostics: [] }

    const b2Updated = block("b2", 1, [{ start: 0, page: 1, top: 40, baseline: 52, bottom: 56, hyphen: false }])
    const bNew = block("b4", 2)
    const next = applyPageMapResponse(prev, {
      reset: false,
      pageCount: 2,
      pageWidth: 595,
      pageHeight: 842,
      updated: [b2Updated, bNew],
      removed: ["b3"],
      order: ["b1", "b2", "b4"],
    })

    expect(next.blocks.map((b) => b.id)).toEqual(["b1", "b2", "b4"])
    expect(next.blocks[0]).toBe(b1)
    expect(next.blocks[1]).toBe(b2Updated)
    expect(next.blocks[2]).toBe(bNew)
    expect(next.blocks[2]!.lines).toEqual([])
  })
})
