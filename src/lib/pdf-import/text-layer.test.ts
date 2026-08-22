import { describe, expect, it } from "vitest"
import { textContentToFragments, type PdfTextItem } from "./text-layer"

function item(str: string): PdfTextItem {
  return { str, transform: [1, 0, 0, 1, 0, 0], width: 10, height: 10, fontName: "F1" }
}

describe("textContentToFragments text normalization", () => {
  it("expands ligatures", () => {
    const fragments = textContentToFragments([item("ﬁle")])
    expect(fragments[0].text).toBe("file")
  })

  it("preserves superscripts, subscripts, and math alphanumerics (no NFKC folding)", () => {
    const fragments = textContentToFragments([item("x² + H₂O, 𝑥")])
    expect(fragments[0].text).toBe("x² + H₂O, 𝑥")
  })

  it("strips soft hyphens and control characters", () => {
    const fragments = textContentToFragments([item("auto\u00admation\u0007end")])
    expect(fragments[0].text).toBe("automationend")
  })
})
