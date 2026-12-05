import { describe, expect, it } from "vitest"
import type { Value } from "platejs"
import { stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import { engineDocumentJson, type EngineDocument } from "./typst-engine"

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
