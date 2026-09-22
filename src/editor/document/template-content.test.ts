import { describe, expect, it, vi } from "vitest"

vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("platejs")
  const stub = (key: string) => createSlatePlugin({ key })
  return {
    BaseEquationPlugin: stub("equation"),
    BaseInlineEquationPlugin: stub("inline_equation"),
    MathRules: { markdown: () => [] },
  }
})

import { createTemplateContent } from "./template-content"
import { getBuiltInTemplates } from "@/lib/template-registry"
import { plateToMarkdown } from "@/editor/export/markdown"

describe("template content producers", () => {
  it("creates heading and body nodes for section seeds", () => {
    const value = createTemplateContent("test", [{
      type: "section",
      name: "Intro",
      overrides: { heading: "Introduction", content: "Body", level: 2 },
    }]) as Array<Record<string, any>>
    expect(value).toEqual([
      expect.objectContaining({ id: "test-1-heading", type: "h2", label: "Intro" }),
      expect.objectContaining({ id: "test-1-body", type: "p", label: "Intro" }),
    ])
    expect((value[1].children as Array<Record<string, unknown>>)[0].text).toBe("Body")
  })

  it("converts Markdown callout content into Plate marks at the input boundary", () => {
    const value = createTemplateContent("test", [{
      type: "callout",
      overrides: { variant: "tip", content: "**Tip:** formatted" },
    }]) as Array<Record<string, any>>
    const callout = value[0]
    const paragraph = callout.children[0] as Record<string, any>
    expect(paragraph.type).toBe("p")
    expect(paragraph.children).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: "Tip:", bold: true }),
    ]))
    expect(paragraph.children).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: " formatted" }),
    ]))
  })

  it("keeps built-in template blocks native instead of defaulting to paragraphs", () => {
    const templates = getBuiltInTemplates()
    const welcome = templates.find((template) => template.id === "welcome")!
    const technical = templates.find((template) => template.id === "technical-doc")!
    const lab = templates.find((template) => template.id === "lab-report")!

    expect(welcome.content.some((node: any) => node.type === "barchart")).toBe(true)
    expect(welcome.content.some((node: any) => node.type === "callout" && node.children[0].children.some((child: any) => child.bold))).toBe(true)
    expect(technical.content.some((node: any) => node.type === "callout" && node.variant === "info")).toBe(true)
    expect(lab.content.some((node: any) => node.type === "table" && node.caption === "Experimental results")).toBe(true)
  })

  it("normalizes image seed captions into Plate children for export", () => {
    const value = createTemplateContent("test", [{
      type: "image",
      overrides: { url: "https://underleaf.dev/figure.png", caption: "A figure" },
    }]) as Array<Record<string, any>>

    expect(value[0].caption).toEqual([{ text: "A figure" }])
    expect(() => plateToMarkdown(value as any)).not.toThrow()
  })

  it("constructs table and list nodes from normalized seed data", () => {
    const value = createTemplateContent("test", [
      { type: "table", overrides: { headers: ["Name", 2], rows: [["A", 1], "invalid"] } },
      { type: "list", overrides: { ordered: true, items: ["First", 2] } },
    ]) as Array<Record<string, any>>

    expect(value[0].children[0].children.map((cell: any) => cell.children[0].text)).toEqual(["Name", "2"])
    expect(value[0].children[1].children.map((cell: any) => cell.children[0].text)).toEqual(["A", "1"])
    expect(value.slice(1).map((node) => node.children[0].text)).toEqual(["First", "2"])
  })
})
