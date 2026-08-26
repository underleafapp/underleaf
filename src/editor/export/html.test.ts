import { describe, expect, it, vi } from "vitest"

// @platejs/math ships an ESM chunk whose top-level katex CSS import cannot be
// loaded natively by Node under Vitest (see compose.test.tsx).
vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("platejs")
  const stub = (key: string) => createSlatePlugin({ key })
  return {
    BaseEquationPlugin: stub("equation"),
    BaseInlineEquationPlugin: stub("inline_equation"),
    MathRules: { markdown: () => [] },
    insertEquation: vi.fn(),
    insertInlineEquation: vi.fn(),
    getEquationHtml: () => "",
  }
})

import { goldenDocumentValue } from "./golden-document"
import { htmlToPlateValue, plateToHtml } from "./html"

describe("plateToHtml", () => {
  it("renders kit static components for the golden document", async () => {
    const html = await plateToHtml(goldenDocumentValue)

    expect(html).toContain("<h1")
    expect(html).toContain("Golden document")
    expect(html).toContain("<strong>")
    expect(html).toContain("bold")
    expect(html).toContain("<em>")
    expect(html).toContain("italic")
    expect(html).toContain("<code>")
    expect(html).toContain("inline-code")
    expect(html).toContain('href="https://underleaf.dev/"')
    expect(html).toContain("<blockquote")
    expect(html).toContain("<ol")
    expect(html).toContain('role="listitem"')
    expect(html).toContain("<table")
    expect(html).toContain('src="https://underleaf.dev/assets/figure.png"')
    expect(html).toContain("save")
    expect(html).toContain("children")
  })

  it("strips editor internals but keeps block identity", async () => {
    const html = await plateToHtml(goldenDocumentValue)
    expect(html).not.toContain("data-slate")
    expect(html).not.toContain('class="')
    expect(html).toContain('data-block-id="golden-h1"')
  })
})

describe("htmlToPlateValue", () => {
  it("deserializes headings and marks against the kit plugins", () => {
    const value = htmlToPlateValue(
      "<h1>Title</h1><p>Hello <strong>world</strong></p>",
    )
    expect(value[0]).toMatchObject({ type: "h1", children: [{ text: "Title" }] })
    const p = value[1] as { type: string; children: Array<Record<string, unknown>> }
    expect(p.type).toBe("p")
    expect(p.children.some((c) => c.bold === true && c.text === "world")).toBe(true)
  })

  it("preserves link targets from list content", () => {
    const value = htmlToPlateValue(
      '<ul><li><a href="https://platejs.org">Plate</a></li><li>Second</li></ul>',
    )
    expect(value.length).toBe(2)
    const first = value[0] as { children: Array<Record<string, unknown>> }
    const linkChild = first.children.find((c) => c.type === "a") as
      | { url: string }
      | undefined
    expect(linkChild?.url).toBe("https://platejs.org")
  })

  it("round trips structural nodes from our own export", async () => {
    const html = await plateToHtml(goldenDocumentValue)
    const value = htmlToPlateValue(html) as Array<{ type: string; children?: unknown[] }>
    const types = new Set(value.map((n) => n.type))
    expect(types.has("h1")).toBe(true)
    expect(types.has("h2")).toBe(true)
    expect(types.has("blockquote")).toBe(true)
    expect(types.has("hr")).toBe(true)
    expect(types.has("img")).toBe(true)
    expect(types.has("code_block")).toBe(true)
    expect(types.has("table")).toBe(true)
    expect(value.filter((n) => n.type === "h2").length).toBe(5)
  })
})
