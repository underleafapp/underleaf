import { describe, expect, it } from "vitest"
import { findImageRegions, type PdfOp, type PdfOps } from "./figures"
import { textContentToFragments } from "./text-layer"

const OPS: PdfOps = {
  transform: 11,
  save: 9,
  restore: 10,
  paintNamedImage: 81,
  paintInlineImage: 82,
}

const IDENTITY = [1, 0, 0, 1, 0, 0]

function op(fn: number, args: unknown[]): PdfOp {
  return { fn, args }
}

const PAGE = { pageWidth: 600, pageHeight: 800 }

describe("findImageRegions", () => {
  it("finds a named image placed with the identity transform", () => {
    const regions = findImageRegions(
      [op(OPS.paintNamedImage, ["img1", 200, 150])],
      IDENTITY,
      OPS,
      PAGE,
    )
    expect(regions).toEqual([{ x: 0, y: -150, width: 200, height: 150 }])
  })

  it("applies transforms to the image placement", () => {
    const regions = findImageRegions(
      [
        op(OPS.transform, [1, 0, 0, 1, 100, 200]),
        op(OPS.paintNamedImage, ["img1", 50, 30]),
      ],
      IDENTITY,
      OPS,
      PAGE,
    )
    expect(regions).toEqual([{ x: 100, y: 170, width: 50, height: 30 }])
  })

  it("tracks save/restore around transforms", () => {
    const regions = findImageRegions(
      [
        op(OPS.save, []),
        op(OPS.transform, [1, 0, 0, 1, 100, 100]),
        op(OPS.paintNamedImage, ["a", 50, 50]),
        op(OPS.restore, []),
        op(OPS.paintNamedImage, ["b", 60, 60]),
      ],
      IDENTITY,
      OPS,
      PAGE,
    )
    expect(regions).toHaveLength(2)
    expect(regions[0]).toMatchObject({ x: 100, y: 50 })
    expect(regions[1]).toMatchObject({ x: 0, y: -60 })
  })

  it("handles inline images via their data object", () => {
    const regions = findImageRegions(
      [op(OPS.paintInlineImage, [{ width: 40, height: 25 }])],
      IDENTITY,
      OPS,
      PAGE,
    )
    expect(regions).toEqual([{ x: 0, y: -25, width: 40, height: 25 }])
  })

  it("filters icons by minimum side", () => {
    const regions = findImageRegions(
      [op(OPS.paintNamedImage, ["icon", 12, 12])],
      IDENTITY,
      OPS,
      PAGE,
    )
    expect(regions).toEqual([])
  })

  it("filters full-page backgrounds by area ratio", () => {
    const regions = findImageRegions(
      [op(OPS.paintNamedImage, ["bg", 600, 800])],
      IDENTITY,
      OPS,
      PAGE,
    )
    expect(regions).toEqual([])
  })

  it("collapses overlapping duplicates", () => {
    const regions = findImageRegions(
      [
        op(OPS.transform, [1, 0, 0, 1, 0, 0]),
        op(OPS.paintNamedImage, ["tile", 100, 100]),
        op(OPS.transform, [1, 0, 0, 1, 5, 5]),
        op(OPS.paintNamedImage, ["tile", 100, 100]),
      ],
      IDENTITY,
      OPS,
      PAGE,
    )
    expect(regions).toHaveLength(1)
  })

  it("ignores non-image ops", () => {
    const regions = findImageRegions(
      [
        op(1, []),
        op(30, []),
        op(OPS.paintInlineImage, [{ width: 60, height: 60 }]),
      ],
      IDENTITY,
      OPS,
      PAGE,
    )
    expect(regions).toHaveLength(1)
  })
})

describe("textContentToFragments", () => {
  it("normalizes PDF user-space coordinates through the page viewport", () => {
    const fragments = textContentToFragments(
      [{ str: "Top", transform: [12, 0, 0, 12, 10, 780], width: 20, height: 12, fontName: "g_d0_f1" }],
      [1, 0, 0, -1, 0, 800],
    )
    expect(fragments[0]).toMatchObject({ x: 10, y: 20, size: 12 })
  })

  it("uses PDF.js style metadata for font classification", () => {
    const fragments = textContentToFragments(
      [{ str: "code", transform: [10, 0, 0, 10, 0, 0], width: 20, height: 10, fontName: "g_d0_f2" }],
      undefined,
      { g_d0_f2: { fontFamily: "Courier New" } },
    )
    expect(fragments[0].monospace).toBe(true)
  })

  it("maps pdfjs text items to fragments", () => {
    const fragments = textContentToFragments([
      { str: "Hello", transform: [12, 0, 0, 12, 10, 20], width: 50, height: 12, fontName: "g_d0_f1" },
    ])
    expect(fragments[0]).toMatchObject({ text: "Hello", x: 10, y: 20, size: 12, width: 50, height: 12 })
  })

  it("detects bold and monospace fonts", () => {
    const fragments = textContentToFragments([
      { str: "B", transform: [10, 0, 0, 10, 0, 0], width: 5, height: 10, fontName: "g_d0_f2" },
    ])
    expect(fragments[0].bold).toBe(false)
    const bold = textContentToFragments([
      { str: "B", transform: [10, 0, 0, 10, 0, 0], width: 5, height: 10, fontName: "Bold" },
    ])
    expect(bold[0].bold).toBe(true)
    const mono = textContentToFragments([
      { str: "c", transform: [10, 0, 0, 10, 0, 0], width: 5, height: 10, fontName: "Courier" },
    ])
    expect(mono[0].monospace).toBe(true)
  })

  it("skips empty strings", () => {
    expect(textContentToFragments([{ str: "", transform: [10, 0, 0, 10, 0, 0], width: 0, height: 10, fontName: "f" }])).toEqual([])
  })

  it("falls back to height when the scale is zero", () => {
    const fragments = textContentToFragments([
      { str: "x", transform: [0, 0, 0, 0, 0, 0], width: 5, height: 8, fontName: "f" },
    ])
    expect(fragments[0].size).toBe(8)
  })
})
