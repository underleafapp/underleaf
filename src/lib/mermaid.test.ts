import { beforeAll, describe, it, expect, vi } from "vitest"
import {
  MermaidRenderError,
  renderMermaid,
  getSvgViewBox,
  mermaidSvgToFile,
  isMermaidTheme,
} from "./mermaid"

// jsdom has no canvas; Pele then measures text with its built-in metrics.
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
})

const FLOWCHART = "flowchart LR\n  A[Add a block] --> B[Export the PDF]"

describe("renderMermaid", () => {
  it("renders labels as native svg text with no css variables", async () => {
    const result = await renderMermaid(FLOWCHART)
    expect(result.svg).toContain("<text")
    expect(result.svg.toLowerCase()).not.toContain("<foreignobject")
    expect(result.svg).not.toContain("var(")
    expect(result.viewBox?.width).toBeGreaterThan(0)
  })

  it("takes the document's colors on the default theme and keeps a named theme's own", async () => {
    const publishing = { style: { accent: "#aa3300" } }
    const themed = await renderMermaid(FLOWCHART, "default", publishing)
    const dark = await renderMermaid(FLOWCHART, "dark", publishing)
    expect(themed.svg).not.toEqual(dark.svg)
    expect(dark.svg).toContain("background:#1f2020")
  })

  it("wraps syntax errors in MermaidRenderError with the line", async () => {
    await expect(renderMermaid("flowchart LR\n  A -->")).rejects.toBeInstanceOf(MermaidRenderError)
    await expect(renderMermaid("flowchart LR\n  A -->")).rejects.toThrow(/line 2/)
  })

  it("rejects empty source", async () => {
    await expect(renderMermaid("   ")).rejects.toBeInstanceOf(MermaidRenderError)
  })

  it("falls back to the default theme for unknown themes", async () => {
    expect((await renderMermaid(FLOWCHART, "banana")).svg).toEqual((await renderMermaid(FLOWCHART)).svg)
  })
})

describe("getSvgViewBox", () => {
  it("parses width and height", () => {
    expect(getSvgViewBox('<svg viewBox="0 0 100 50"></svg>')).toEqual({ width: 100, height: 50 })
    expect(getSvgViewBox('<svg viewBox=\'0 0 12.5 7.25\'></svg>')).toEqual({ width: 12.5, height: 7.25 })
  })

  it("rejects missing or degenerate view boxes", () => {
    expect(getSvgViewBox("<svg></svg>")).toBeNull()
    expect(getSvgViewBox('<svg viewBox="0 0 0 0"></svg>')).toBeNull()
    expect(getSvgViewBox('<svg viewBox="0 0 -5 -5"></svg>')).toBeNull()
    expect(getSvgViewBox("not an svg")).toBeNull()
  })
})

describe("mermaidSvgToFile", () => {
  it("creates an svg file with the correct mime type", () => {
    const file = mermaidSvgToFile("<svg/>")
    expect(file.type).toBe("image/svg+xml")
    expect(file.name).toBe("diagram.svg")
  })
})

describe("isMermaidTheme", () => {
  it("accepts only known themes", () => {
    for (const theme of ["default", "neutral", "forest", "dark"]) {
      expect(isMermaidTheme(theme)).toBe(true)
    }
    expect(isMermaidTheme("banana")).toBe(false)
    expect(isMermaidTheme(undefined)).toBe(false)
    expect(isMermaidTheme(42)).toBe(false)
  })
})
