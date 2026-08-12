import { describe, it, expect } from "vitest"
import { getDefaultBlockName, getDefaultData, getDefaultVariables, type BlockType } from "./block"

describe("getDefaultBlockName", () => {
  const cases: [BlockType, string][] = [
    ["cover", "Cover Page"],
    ["section", "Section"],
    ["code", "Code Block"],
    ["image", "Image"],
    ["problem", "Problem"],
    ["table", "Table"],
    ["toc", "Table of Contents"],
    ["appendix", "Appendix"],
    ["hr", "Horizontal Rule"],
    ["pagebreak", "Page Break"],
    ["math", "Math Equation"],
    ["barchart", "Bar Chart"],
    ["callout", "Callout"],
    ["blockquote", "Block Quote"],
    ["definition", "Definition"],
    ["contact", "Contact"],
    ["experience", "Experience"],
    ["education", "Education"],
    ["project", "Project"],
    ["shape", "Shape"],
    ["list", "List"],
    ["footnote", "Footnote"],
    ["ref", "Reference"],
    ["bibliography", "Bibliography"],
  ]

  for (const [type, expected] of cases) {
    it(`returns "${expected}" for "${type}"`, () => {
      expect(getDefaultBlockName(type)).toBe(expected)
    })
  }
})

describe("getDefaultData", () => {
  it("returns empty string fields for cover", () => {
    const data = getDefaultData("cover") as any
    expect(data.title).toBe("")
    expect(data.author).toBe("")
    expect(data.lines).toEqual([])
  })

  it("returns default language for code block", () => {
    const data = getDefaultData("code") as any
    expect(data.language).toBe("python")
    expect(data.code).toBe("")
  })

  it("returns empty objects for hr and pagebreak", () => {
    expect(getDefaultData("hr")).toEqual({})
    expect(getDefaultData("pagebreak")).toEqual({})
  })

  it("returns isBlock true for math", () => {
    const data = getDefaultData("math") as any
    expect(data.isBlock).toBe(true)
    expect(data.equation).toBe("")
  })

  it("returns heading/content empty for section", () => {
    const data = getDefaultData("section") as any
    expect(data.heading).toBe("")
    expect(data.content).toBe("")
  })

  it("returns info variant for callout", () => {
    const data = getDefaultData("callout") as any
    expect(data.variant).toBe("info")
  })

  it("returns bordered variant for blockquote", () => {
    const data = getDefaultData("blockquote") as any
    expect(data.variant).toBe("bordered")
  })

  it("returns inline variant for definition", () => {
    const data = getDefaultData("definition") as any
    expect(data.variant).toBe("inline")
  })

  it("returns default fields for experience", () => {
    const data = getDefaultData("experience") as any
    expect(data.isCurrent).toBe(false)
    expect(data.bullets).toEqual([""])
    expect(data.technologies).toEqual([])
  })

  it("returns default fields for barchart", () => {
    const data = getDefaultData("barchart") as any
    expect(data.labels).toEqual(["", "", ""])
    expect(data.datasets).toEqual([{ label: "", data: [0, 0, 0] }])
    expect(data.colors).toHaveLength(8)
  })

  it("returns default fields for contact", () => {
    const data = getDefaultData("contact") as any
    expect(data.layout).toBe("horizontal")
    expect(data.links).toEqual([])
  })

  it("returns default fields for shape", () => {
    const data = getDefaultData("shape") as any
    expect(data.shapeType).toBe("rect")
    expect(data.fill).toBe("")
    expect(data.stroke).toBe("#000000")
  })

  it("returns default fields for list", () => {
    const data = getDefaultData("list") as any
    expect(data.ordered).toBe(false)
    expect(data.items).toEqual([""])
  })

  it("returns default fields for ref", () => {
    const data = getDefaultData("ref") as any
    expect(data.target).toBe("")
    expect(data.supplement).toBe("")
  })

  it("returns default fields for bibliography", () => {
    const data = getDefaultData("bibliography") as any
    expect(data.title).toBe("References")
    expect(data.entries).toEqual([])
  })

  it("returns default fields for table", () => {
    const data = getDefaultData("table") as any
    expect(data.headers).toHaveLength(3)
    expect(data.rows).toHaveLength(3)
    expect(data.showHeader).toBe(true)
  })

  it("returns default fields for image", () => {
    const data = getDefaultData("image") as any
    expect(data.file).toBeNull()
    expect(data.preview).toBe("")
    expect(data.width).toBe("100%")
  })

  it("returns default fields for appendix", () => {
    const data = getDefaultData("appendix") as any
    expect(data.title).toBe("")
    expect(data.content).toBe("")
  })

  it("returns default fields for toc", () => {
    const data = getDefaultData("toc") as any
    expect(data.title).toBe("Table of Contents")
  })
})

describe("getDefaultVariables", () => {
  it("returns empty array", () => {
    expect(getDefaultVariables()).toEqual([])
  })
})
