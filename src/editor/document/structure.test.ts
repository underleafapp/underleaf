import { describe, expect, it } from "vitest"
import { onlyPlainParagraphsChanged, structureToken } from "./structure"

const p = (text: string) => ({ type: "p", id: text, children: [{ text }] })
const cited = (text: string) => ({ type: "p", id: text, children: [{ text }, { type: "cite", children: [{ text: "" }] }] })

describe("structureToken", () => {
  it("keeps the token while only plain paragraphs change", () => {
    const heading = { type: "h1", id: "h", children: [{ text: "Title" }] }
    const first = [heading, p("a")]
    const second = [heading, p("ab")]
    expect(onlyPlainParagraphsChanged(first, second)).toBe(true)
    const token = structureToken(first)
    expect(structureToken(second)).toBe(token)
  })

  it("changes when a heading, an inline node or the block count changes", () => {
    const base = [p("a"), cited("b")]
    const token = structureToken(base)
    const withCite = [p("a"), cited("bc")]
    expect(structureToken(withCite)).not.toBe(token)
    const longer = [...withCite, p("c")]
    expect(onlyPlainParagraphsChanged(withCite, longer)).toBe(false)
    expect(onlyPlainParagraphsChanged([p("a")], [{ type: "h2", id: "a", children: [{ text: "a" }] }])).toBe(false)
  })
})
