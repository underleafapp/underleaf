import { describe, expect, it } from "vitest"
import type { Value } from "platejs"
import { underleafMarkdown } from "../../headless-underleaf-markdown"
import { FOOTNOTE_AGAIN_KEY, FOOTNOTE_KEY, prepareFootnotes } from "./footnotes"

const p = (id: string, children: unknown[]) => ({ id, type: "p", children })
const ref = (id: string, identifier: string) => ({ id, type: "footnoteReference", identifier, children: [{ text: "" }] })
const def = (id: string, identifier: string, text: string) => ({ id, type: "footnoteDefinition", identifier, children: [p(`${id}-p`, [{ text }])] })

describe("prepareFootnotes", () => {
  it("inlines definitions at their first reference, numbers by first use and drops definitions", () => {
    const untouched = p("plain", [{ text: "No notes here." }])
    const value = [
      untouched,
      p("a", [{ text: "One" }, ref("r1", "x"), { text: " two" }, ref("r2", "y")]),
      p("b", [{ text: "Again" }, ref("r3", "x")]),
      def("dy", "y", "Why."),
      def("dx", "x", "Ex."),
    ] as unknown as Value
    const { value: out, numbers, missing } = prepareFootnotes(value)
    expect(out).toHaveLength(3)
    expect(out[0]).toBe(untouched)
    const [first, second] = (out[1] as { children: Record<string, unknown>[] }).children.filter((child) => child.type === FOOTNOTE_KEY)
    expect(first).toMatchObject({ n: 1, children: [{ text: "Ex." }] })
    expect(second).toMatchObject({ n: 2, children: [{ text: "Why." }] })
    expect((out[2] as { children: Record<string, unknown>[] }).children[1]).toMatchObject({ type: FOOTNOTE_AGAIN_KEY, n: 1 })
    expect([...numbers]).toEqual([["x", 1], ["y", 2]])
    expect(missing).toEqual([])
  })

  it("shows the identifier for a missing definition and joins multi-paragraph notes", () => {
    const value = [
      p("a", [{ text: "A" }, ref("r1", "gone"), ref("r2", "two")]),
      { id: "d", type: "footnoteDefinition", identifier: "two", children: [p("d1", [{ text: "First." }]), p("d2", [{ text: "Second." }])] },
    ] as unknown as Value
    const { value: out, missing } = prepareFootnotes(value)
    const notes = (out[0] as { children: Record<string, unknown>[] }).children.filter((child) => child.type === FOOTNOTE_KEY)
    expect(notes[0]).toMatchObject({ n: 1, children: [{ text: "gone" }] })
    expect(notes[1]).toMatchObject({ children: [{ text: "First." }, { text: " " }, { text: "Second." }] })
    expect(missing).toEqual(["gone"])
  })
})

describe("page references in Underleaf Markdown", () => {
  it("parses @id{.page} as a page ref and writes it back", () => {
    const markdown = "# Methods {#sec-methods}\n\nSee page @sec-methods{.page} for details."
    const { content } = underleafMarkdown.parse(markdown)
    const paragraph = content[1] as { children: Record<string, unknown>[] }
    expect(paragraph.children.find((child) => child.type === "ref")).toMatchObject({ target: "sec-methods", form: "page" })
    expect(underleafMarkdown.serialize(content)).toContain("See page @sec-methods{.page} for details.")
  })

  it("keeps {.page} after a citation key as text", () => {
    const { content } = underleafMarkdown.parse("Hello @someone{.page} there.")
    expect(JSON.stringify(content)).toContain("@someone{.page}")
  })
})
