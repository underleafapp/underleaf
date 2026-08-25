import { describe, expect, it, vi } from "vitest"

// @platejs/math ships an ESM chunk whose top-level katex CSS import cannot be
// loaded natively by Node under Vitest (see compose.test.tsx). The markdown
// rules stub keeps that chunk out of the graph; these tests do not exercise
// math rendering beyond serialization metadata.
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
import { markdownToPlateValue, plateToMarkdown } from "./markdown"

describe("plateToMarkdown", () => {
  const md = plateToMarkdown(goldenDocumentValue)

  it("serializes headings, marks, links and inline code", () => {
    expect(md).toContain("# Golden document")
    expect(md).toContain("## Lists")
    expect(md).toContain("**bold**")
    expect(md).toContain("_italic_")
    expect(md).toContain("`inline-code`")
    expect(md).toContain("[link](https://underleaf.dev)")
  })

  it("serializes flat lists, todos and nesting depth", () => {
    expect(md).toContain("* Bullet one")
    expect(md).toMatch(/^\s+\* Nested bullet$/m)
    expect(md).toContain("1. Numbered step")
    expect(md).toContain("* [x] Shipped task")
    expect(md).toContain("* [ ] Open task")
  })

  it("serializes quote, code fences, tables and images", () => {
    expect(md).toContain("> A quoted line.")
    expect(md).toContain("```ts")
    expect(md).toContain("const doc = editor.children")
    expect(md).toMatch(/^\| -+ \| -+ \|$/m)
    expect(md).toContain("Round trip")
    expect(md).toContain("![](https://underleaf.dev/assets/figure.png)")
    expect(md).toContain("***")
  })

  it("serializes block math and falls back to MDX for callouts", () => {
    expect(md).toContain("$$\nE = mc^2\n$$")
    expect(md).toContain("$a^2 + b^2 = c^2$")
    expect(md).toContain("<callout")
  })

  it("is idempotent on the core markdown-mappable subset", () => {
    const byId = new Map(goldenDocumentValue.map((node) => [node.id, node]))
    const core = [
      "golden-h1",
      "golden-p-marks",
      "golden-ul-1",
      "golden-ul-2",
      "golden-ul-3",
      "golden-ol-1",
      "golden-todo-1",
      "golden-todo-2",
      "golden-quote",
      "golden-hr",
      "golden-image",
      "golden-code",
      "golden-table",
    ].map((id) => byId.get(id)!)
    const first = plateToMarkdown(core)
    const second = plateToMarkdown(markdownToPlateValue(first))
    expect(second).toBe(first)
  })
})

describe("markdownToPlateValue", () => {
  it("deserializes headings and inline marks into Plate nodes", () => {
    const value = markdownToPlateValue(
      "# Title\n\nHello **world** and `code`.",
    )
    expect(value[0]).toMatchObject({ type: "h1", children: [{ text: "Title" }] })
    const p = value[1] as { type: string; children: Array<Record<string, unknown>> }
    expect(p.type).toBe("p")
    expect(p.children.some((c) => c.bold === true && c.text === "world")).toBe(true)
    expect(p.children.some((c) => c.code === true && c.text === "code")).toBe(true)
  })

  it("deserializes lists and links into the canonical flat list model", () => {
    const value = markdownToPlateValue(
      "- [Plate](https://platejs.org)\n- Second",
    )
    expect(value.length).toBeGreaterThanOrEqual(2)
    const first = value[0] as {
      type: string
      listStyleType?: string
      indent?: number
      children: Array<Record<string, unknown>>
    }
    expect(first.type).toBe("p")
    expect(first.listStyleType).toBe("disc")
    expect(first.indent).toBe(1)
    const linkChild = first.children.find((c) => c.type === "a") as
      | { url: string; children: Array<{ text: string }> }
      | undefined
    expect(linkChild?.url).toBe("https://platejs.org")
  })
})
