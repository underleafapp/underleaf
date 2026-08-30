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
    expect(technical.content.some((node: any) => node.type === "definition" && node.title === "Term")).toBe(true)
    expect(lab.content.some((node: any) => node.type === "table" && node.caption === "Experimental results")).toBe(true)
  })
})
