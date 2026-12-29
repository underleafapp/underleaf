import { describe, expect, it, vi } from "vitest"
import { collectQuality, contrast, measureQuality, type QualityBlock } from "./print-quality"

const size = { widthPx: 800, heightPx: 1000, marginPx: 100, pageCount: 2, hasCover: false, chapterBreaks: false }
const block = (blockId: string, top: number, bottom: number, kind = "p"): QualityBlock => ({ blockId, top, bottom, kind })

describe("print quality", () => {
  it("flags a split QPS value but allows a unit on a second line", () => {
    const sheet = document.createElement("div")
    sheet.innerHTML = '<div data-slate-editor><table data-slate-node="element"><tbody><tr><td>18,400</td></tr></tbody></table></div>'
    const table = sheet.querySelector("table")!
    table.getBoundingClientRect = () => new DOMRect(100, 100, 600, 80)
    const create = document.createRange.bind(document)
    const mock = vi.spyOn(document, "createRange").mockImplementation(() => {
      const range = create()
      range.getClientRects = () => [
        new DOMRect(100, 100, 36, 12),
        ...(range.toString().length > 5 ? [new DOMRect(100, 115, 8, 12)] : []),
      ] as unknown as DOMRectList
      return range
    })
    try {
      const codes = () => measureQuality(sheet, size, [{ id: "qps", type: "table" }]).issues.map(i => i.code)
      expect(codes()).toContain("wrapped-number")
      table.rows[0]!.cells[0]!.textContent = "18400 QPS"
      expect(codes()).not.toContain("wrapped-number")
    } finally {
      mock.mockRestore()
    }
  })

  it("ignores hidden code toolbar icons but still catches genuine margin overflow", () => {
    const sheet = document.createElement("div")
    sheet.innerHTML = '<div data-slate-editor><div data-slate-node="element"><div data-underleaf-ui><svg></svg></div><pre>print(1)</pre></div></div>'
    const code = sheet.querySelector<HTMLElement>("[data-slate-node]")!
    const measure = () => measureQuality(sheet, size, [{ id: "code", type: "code_block" }]).issues.map(i => i.code)
    code.getBoundingClientRect = () => new DOMRect(100, 100, 600, 80)
    expect(measure()).not.toContain("horizontal-overflow")
    code.getBoundingClientRect = () => new DOMRect(100, 100, 620, 80)
    expect(measure()).toContain("horizontal-overflow")
  })
  it("ranks errors first and anchors the whitespace suggestion to the next block", () => {
    const report = collectQuality(size)
    report.add("text-clipped", 2, "fig", "Clipped", "Resize", true)
    const result = report.finish([block("text", 100, 500), { ...block("fig", 1100, 1520, "drawing"), figureWidth: 100 }])
    expect(result.reviewPages).toEqual([2, 1])
    expect(result.issues[1]).toMatchObject({ page: 1, blockId: "fig", code: "excessive-whitespace", suggestedWidth: 86 })
    expect(result.issues[1]?.message).toContain("50%")
  })

  it("respects covers, chapter starts, explicit breaks and short single-page letters", () => {
    const intro = block("intro", 100, 180)
    const heading = block("chapter", 1100, 1130, "h1")
    expect(collectQuality({ ...size, hasCover: true }).finish([heading]).issues).toEqual([])
    expect(collectQuality({ ...size, chapterBreaks: true }).finish([intro, heading]).issues).toEqual([])
    expect(collectQuality(size).finish([intro, block("break", 200, 200, "pagebreak"), heading]).issues).toEqual([])
    expect(collectQuality({ ...size, pageCount: 1 }).finish([intro]).issues).toEqual([])
  })

  it("distinguishes stranded headings, isolated lines and blank pages", () => {
    const result = collectQuality({ ...size, pageCount: 4 }).finish([
      block("h", 820, 890, "h2"),
      { ...block("body", 1100, 2140), lines: [1110, 1140, 1180, 2110] },
    ])
    expect(result.issues.map(i => [i.code, i.page])).toEqual([["stranded-heading", 1], ["isolated-line", 3], ["blank-page", 4]])
  })

  it("bounds output, deduplicates findings, and keeps later errors", () => {
    const q = collectQuality({ ...size, pageCount: 120 })
    for (let page = 1; page <= 120; page++) {
      for (let i = 0; i < 3; i++) q.add("small-text", page, "body", "Small", "Resize")
    }
    q.add("text-clipped", 119, "body", "Clipped", "Wrap", true)
    const result = q.finish([])
    expect(result).toMatchObject({ errors: 1, warnings: 120, truncated: true, pagesWithIssues: 120 })
    expect(result.issues).toHaveLength(100)
    expect(result.issues.some(i => i.severity === "error")).toBe(true)
    expect(result.reviewPages).toHaveLength(24)
    expect(result.reviewPages[0]).toBe(119)
  })

  it("checks contrast only when both computed colors are known", () => {
    expect(contrast("rgb(0, 0, 0)", "rgb(255, 255, 255)")).toBe(21)
    expect(contrast("rgb(170, 170, 170)", "rgb(255, 255, 255)")).toBeLessThan(3)
    expect(contrast("rgb(0, 0, 0)", "rgba(255, 255, 255, 0.4)")).toBeUndefined()
  })
})
