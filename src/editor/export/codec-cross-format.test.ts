import { describe, expect, it, vi } from "vitest"

// @platejs/math imports KaTeX CSS at module scope, which Vitest cannot load in
// Node. The fixture below intentionally exercises only the codec-neutral IR
// subset, so keeping the math plugin out of this test graph is sufficient.
vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("@platejs/core")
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

import { documentIrToPlateValue } from "./document-ir"
import { htmlToPlateValue, plateToHtml } from "./html"
import { markdownToPlateValue, plateToMarkdown } from "./markdown"

const fixture = documentIrToPlateValue([
  { kind: "heading", id: "intro", level: 2, children: [{ kind: "text", text: "Codec fixture" }] },
  { kind: "paragraph", id: "body", children: [{ kind: "text", text: "Portable content" }] },
  { kind: "list-item", id: "item", ordered: false, children: [{ kind: "text", text: "One item" }] },
  { kind: "code", id: "code", language: "ts", lines: ["const answer = 42"] },
  { kind: "table", id: "table", headers: ["Name", "Value"], rows: [["answer", "42"]] },
  { kind: "horizontal-rule", id: "rule" },
])

function contentTypes(value: unknown): string[] {
  return Array.isArray(value)
    ? value.flatMap((node) => {
        if (!node || typeof node !== "object") return []
        const type = (node as { type?: unknown }).type
        return typeof type === "string" ? [type] : []
      })
    : []
}

describe("document codec cross-format contract", () => {
  it("round-trips the shared IR through Markdown and HTML codecs", async () => {
    const markdown = plateToMarkdown(fixture)
    const fromMarkdown = markdownToPlateValue(markdown)
    const html = await plateToHtml(fromMarkdown)
    const fromHtml = htmlToPlateValue(html)

    expect(markdown).toContain("## Codec fixture")
    expect(markdown).toContain("* One item")
    expect(markdown).toContain("```ts")
    expect(markdown).toMatch(/\| Name\s+\| Value \|/)
    expect(html).toContain("<h2")
    expect(html).toContain("<table")
    expect(html).toContain("<hr")
    expect(contentTypes(fromHtml)).toEqual(["h2", "p", "p", "code_block", "table", "hr"])
    expect((fromHtml[0] as { children: Array<{ text?: string }> }).children[0]?.text).toBe("Codec fixture")
    expect(fromHtml[2]).toMatchObject({ listStyleType: 'disc', children: [{ text: 'One item' }] })
    expect((fromHtml[3] as { children: Array<{ children: Array<{ text?: string }> }> }).children[0]?.children[0]?.text).toContain("const answer = 42")
  })
})
