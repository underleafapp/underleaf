import { describe, expect, it } from "vitest"
import { buildPrintCssParts } from "@underleaf/document-export/print/print-css"
import { buildSheetCss, buildSheetFront, marginBoxesFor, sheetGeometry, PAGE_GAP_PX } from "./sheet-css"
import { contrastRatio, resolveTheme } from "@underleaf/document-core/theme"
import { darkViewPublishing } from "./view-publishing"

describe("continuous dark view", () => {
  it("keeps a readable colored accent for diagrams and charts without editing the document", () => {
    const original = { theme: "report", style: { accent: "#1e40af" } }
    const view = darkViewPublishing(original as never)
    const theme = resolveTheme(view)
    expect(contrastRatio(theme.accent, theme.bg)).toBeGreaterThanOrEqual(5)
    expect(theme.accent).not.toBe(theme.ink)
    expect(theme.chart[0]).toBe(theme.accent)
    expect(original.style).toEqual({ accent: "#1e40af" })
    expect(darkViewPublishing(view)).toBe(view)
  })
})

describe("sheetGeometry", () => {
  it("follows the document's paper and margins", () => {
    const a4 = sheetGeometry({})
    expect(a4.widthPx).toBeCloseTo((210 * 96) / 25.4)
    expect(a4.contentHeightPx).toBeCloseTo(((297 - 50) * 96) / 25.4)
    expect(a4.periodPx).toBeCloseTo(a4.heightPx + PAGE_GAP_PX)
    expect(a4.jumpPx).toBeCloseTo(2 * a4.marginPx + PAGE_GAP_PX)
    expect(sheetGeometry({ paperSize: "us-letter", margin: "wide" } as never).widthPx).toBeCloseTo((215.9 * 96) / 25.4)
  })
})

describe("buildSheetCss", () => {
  it("scopes the print rules to the sheet and keeps blocks that only hide in print", () => {
    const parts = buildPrintCssParts({}, { title: "T", hasCover: false })
    // The rules the editor drops must still be the ones print declares.
    expect(parts.content).toContain("details { display: none; }")
    expect(parts.content).toContain("video, audio, iframe { display: none; }")

    const css = buildSheetCss({ fontSize: 12 } as never, { title: "T", hasCover: false, hasFrontMatter: false })
    expect(css).toContain(".ul-sheet:where(:not([data-version])) {")
    expect(css).toContain("--ul-size: 12pt;")
    expect(css).toContain("blockquote { margin: 0.9em 0;")
    // Blocks that print hides stay visible in the editor.
    expect(css).not.toContain("details { display: none; }")
    expect(css).not.toContain("video, audio, iframe { display: none; }")
    expect(css).not.toContain("@page")
    expect(css).not.toContain(":root")
  })

  it("drops the first block's top margin only when no title block sits above it", () => {
    const options = { title: "T", hasCover: false }
    const rule = '[data-slate-editor] > :first-child [data-slate-node="element"]:first-child'
    expect(buildSheetCss({}, { ...options, hasFrontMatter: false })).toContain(rule)
    expect(buildSheetCss({}, { ...options, hasFrontMatter: true })).not.toContain(rule)
  })
})

describe("buildSheetFront", () => {
  it("renders the title block and cover from publishing settings", () => {
    expect(buildSheetFront({})).toEqual({ coverHtml: "", frontHtml: "" })
    expect(buildSheetFront({ frontMatter: { title: "On <pages>" } } as never).frontHtml).toContain("On &lt;pages&gt;")
    const front = buildSheetFront({ frontMatter: { title: "On <pages>", abstract: "Found." }, coverPage: { enabled: true } } as never)
    // The cover falls back to the front matter's title, which the title block then leaves to it: one opener.
    expect(front.coverHtml).toContain("On &lt;pages&gt;")
    expect(front.frontHtml).not.toContain("On &lt;pages&gt;")
    expect(front.frontHtml).toContain("Found.")
  })
})

describe("marginBoxesFor", () => {
  it("numbers pages as print does", () => {
    const options = { title: "Doc", hasCover: false }
    expect(marginBoxesFor(0, {}, options).number).toBe("1")
    expect(marginBoxesFor(0, { maxPages: 1 }, options).number).toBeUndefined()
    expect(marginBoxesFor(0, { maxPages: 1, pageNumbers: true }, options).number).toBe("1")
    expect(marginBoxesFor(2, { pageNumbers: false } as never, options).number).toBeUndefined()
    expect(marginBoxesFor(0, { pageNumberStart: 2 } as never, options).number).toBeUndefined()
    expect(marginBoxesFor(1, { pageNumberStart: 2 } as never, options).number).toBe("1")
    // The cover is not counted and shows nothing.
    expect(marginBoxesFor(0, { header: true } as never, { title: "Doc", hasCover: true })).toEqual({ fontSizePt: 9 })
    expect(marginBoxesFor(1, { header: true } as never, { title: "Doc", hasCover: true })).toMatchObject({ header: "Doc", number: "1" })
  })
})
