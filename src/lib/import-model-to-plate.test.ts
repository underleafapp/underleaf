import { describe, expect, it, vi } from "vitest"

vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("platejs")
  const stub = (key: string) => createSlatePlugin({ key })
  return {
    BaseEquationPlugin: stub("equation"),
    BaseInlineEquationPlugin: stub("inline_equation"),
    MathRules: { markdown: () => [] },
    getEquationHtml: () => "",
  }
})

import { importModelToPlateValue } from "./import-model-to-plate"
import { plateToMarkdown } from "@/editor/export/markdown"
import { plateToHtml } from "@/editor/export/html"

describe("importModelToPlateValue", () => {
  it("does not create a page break from an empty item that produced no node", () => {
    const value = importModelToPlateValue([
      { id: "empty", kind: "paragraph", page: 1, confidence: "high", text: "   " },
      { id: "heading", kind: "heading", page: 2, confidence: "high", level: 1, text: "Page two" },
    ])

    expect(value).toHaveLength(1)
    expect(value[0]).toMatchObject({ type: "h1" })
  })

  it("does not duplicate an explicit page break at a page boundary", () => {
    const value = importModelToPlateValue([
      { id: "first", kind: "paragraph", page: 1, confidence: "high", text: "First page" },
      { id: "break", kind: "pagebreak", page: 2, confidence: "high" },
      { id: "second", kind: "paragraph", page: 2, confidence: "high", text: "Second page" },
    ])

    expect(value.filter((node) => (node as { type?: string }).type === "pagebreak")).toHaveLength(1)
  })

  it("drops malformed table cells and rows without aborting the complete import", () => {
    const value = importModelToPlateValue([
      {
        id: "table",
        kind: "table",
        page: 1,
        confidence: "high",
        headers: ["Name", 42] as unknown as string[],
        rows: [["Ada", "Lovelace"], null, ["Grace"]] as unknown as string[][],
      },
      { id: "after", kind: "paragraph", page: 1, confidence: "high", text: "Still imported" },
    ])

    const table = value[0] as { type: string; children: Array<{ children: unknown[] }> }
    expect(table.type).toBe("table")
    expect(table.children).toHaveLength(3)
    expect(value[1]).toMatchObject({ type: "p" })
  })

  it("uses a Plate caption fragment for imported images so static exports render it", async () => {
    const value = importModelToPlateValue([{
      id: "figure",
      kind: "image",
      page: 1,
      confidence: "high",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      preview: "https://underleaf.dev/figure.png",
      file: new File(["image"], "figure.png", { type: "image/png" }),
      caption: "  Imported figure  ",
    }])

    expect(value[0]).toMatchObject({ caption: [{ text: "Imported figure" }] })
    expect(() => plateToMarkdown(value)).not.toThrow()
    await expect(plateToHtml(value)).resolves.toContain("Imported figure")
  })

  it("omits blank image captions instead of creating an invalid empty value", () => {
    const value = importModelToPlateValue([{
      id: "figure",
      kind: "image",
      page: 1,
      confidence: "high",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      file: new File(["image"], "figure.png", { type: "image/png" }),
      caption: " \n ",
    }]) as Array<Record<string, unknown>>

    expect(value[0]).not.toHaveProperty("caption")
  })
})
