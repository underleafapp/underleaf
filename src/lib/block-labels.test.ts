import { describe, it, expect } from "vitest"
import { collectBlockLabels } from "./block-labels"
import { renderTemplate } from "@/lib/templates/render"
import type { Block } from "@/types/block"

function block(type: Block["type"], data: Record<string, unknown>, overrides: Record<string, unknown> = {}): Block {
  return { id: "b1", type, name: type, data, ...overrides } as unknown as Block
}

describe("collectBlockLabels", () => {
  it("returns an empty list for no blocks", () => {
    expect(collectBlockLabels([])).toEqual([])
  })

  it("collects labels from every label-emitting block type", () => {
    const blocks = [
      block("section", { heading: "Intro", label: "sec:intro" }),
      block("code", { code: "x", label: "code:x" }),
      block("image", { caption: "Chart", label: "fig:chart", _imageId: "img1" }),
      block("table", { caption: "Data", label: "tab:data" }),
      block("math", { equation: "x", isBlock: true, label: "eq:x" }),
      block("mermaid", { caption: "Flow", label: "diag:flow", _imageId: "img2" }),
      block("drawing", { caption: "Sketch", label: "fig:sketch", _imageId: "img3" }),
    ]
    const labels = collectBlockLabels(blocks, { headingNumbering: "1.1" })
    expect(labels).toHaveLength(7)
    expect(labels.map((l) => l.label)).toEqual([
      "code:x", "diag:flow", "eq:x", "fig:chart", "fig:sketch", "sec:intro", "tab:data",
    ])
  })

  it("uses the section heading as description", () => {
    const labels = collectBlockLabels([block("section", { heading: "Intro", label: "sec:intro" })], { headingNumbering: "1.1" })
    expect(labels[0].description).toBe("Intro")
  })

  it("uses the caption as description for figure-like blocks", () => {
    const labels = collectBlockLabels([block("image", { caption: "Chart", label: "fig:chart", _imageId: "img1" })])
    expect(labels[0].description).toBe("Chart")
  })

  it("omits the description when caption is missing", () => {
    // Offered sections always carry a heading (heading-less sections are
    // excluded — their labels land on un-referenceable elements), so the
    // only offered labels without a description are caption-less figures
    // and code blocks.
    const labels = collectBlockLabels([
      block("image", { caption: "", label: "fig:b", _imageId: "img1" }),
      block("code", { code: "x", label: "code:x" }),
    ])
    expect(labels.map((l) => l.description)).toEqual([undefined, undefined])
  })

  it("ignores blocks without a label", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "Intro" }),
      block("toc", { title: "Contents" }),
      block("ref", { target: "sec:intro" }),
    ])
    expect(labels).toEqual([])
  })

  it("sanitizes labels to match Typst emission", () => {
    const labels = collectBlockLabels([block("section", { heading: "Intro", label: "My Section!" })], { headingNumbering: "1.1" })
    expect(labels[0].label).toBe("My-Section")
  })

  it("ignores whitespace-only labels", () => {
    const labels = collectBlockLabels([block("section", { heading: "Intro", label: "   " })], { headingNumbering: "1.1" })
    expect(labels).toEqual([])
  })

  it("dedupes labels that collide after sanitization", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "A", label: "my section" }),
      block("section", { heading: "B", label: "my-section" }),
    ], { headingNumbering: "1.1" })
    expect(labels).toHaveLength(1)
    expect(labels[0].label).toBe("my-section")
  })

  it("excludes disabled blocks", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "Hidden", label: "sec:hidden" }, { disabled: true }),
      block("section", { heading: "Visible", label: "sec:visible" }),
    ], { headingNumbering: "1.1" })
    expect(labels.map((l) => l.label)).toEqual(["sec:visible"])
  })

  it("sorts labels alphabetically", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "Z", label: "z:sec" }),
      block("section", { heading: "A", label: "a:sec" }),
      block("section", { heading: "M", label: "m:sec" }),
    ], { headingNumbering: "1.1" })
    expect(labels.map((l) => l.label)).toEqual(["a:sec", "m:sec", "z:sec"])
  })

  it("excludes empty sections whose label is never emitted", () => {
    const labels = collectBlockLabels([block("section", { heading: "", content: "", label: "sec:empty" })])
    expect(labels).toEqual([])
  })

  it("excludes heading-less sections: the label would land on a paragraph, block or align", () => {
    // Verified against the compiler in ref-labels-wasm.test.ts: Typst
    // refuses references to paragraphs, plain blocks and align-wrapped
    // elements, so heading-less sections can never be safe ref targets.
    const labels = collectBlockLabels([
      block("section", { heading: "", content: "Body text", label: "sec:body" }),
      block("section", { heading: "", content: "", backgroundColor: "#f0f0f0", label: "sec:bg" }),
      block("section", { heading: "", content: "Body", alignment: "center", label: "sec:align" }),
    ])
    expect(labels).toEqual([])
  })

  it("excludes heading-less sections whose background color is invalid", () => {
    // normalizeColor() rejects "notacolor", so the renderer emits nothing
    // (no label at all) — offering it would promise a label that never
    // appears in the PDF.
    const labels = collectBlockLabels([block("section", { heading: "", content: "", backgroundColor: "notacolor", label: "sec:bogus" })])
    expect(labels).toEqual([])
  })

  it("excludes decorative sections that plain blocks cannot be referenced", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "Deco", variant: "decorative", content: "", label: "sec:deco" }),
    ])
    expect(labels).toEqual([])
  })

  it("excludes decorative sections even when they carry a background color", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "Deco", variant: "decorative", backgroundColor: "#f0f0f0", label: "sec:decobg" }),
    ])
    expect(labels).toEqual([])
  })

  it("excludes images without an uploaded file", () => {
    const labels = collectBlockLabels([block("image", { caption: "", label: "fig:nowhere" })])
    expect(labels).toEqual([])
  })

  it("excludes mermaid and drawing blocks without an uploaded file", () => {
    const labels = collectBlockLabels([
      block("mermaid", { caption: "", label: "diag:nowhere" }),
      block("drawing", { caption: "", label: "fig:nowhere" }),
    ])
    expect(labels).toEqual([])
  })

  it("excludes inline math equations from references", () => {
    const labels = collectBlockLabels([block("math", { equation: "x", isBlock: false, label: "eq:inline" })])
    expect(labels).toEqual([])
  })

  it("excludes math blocks whose isBlock is not truthy (mirrors the renderer)", () => {
    // renderMath treats missing/non-boolean isBlock as inline math, whose
    // label is un-referenceable.
    const labels = collectBlockLabels([block("math", { equation: "x", label: "eq:undef" })])
    expect(labels).toEqual([])
  })

  it("excludes math blocks with an empty equation", () => {
    const labels = collectBlockLabels([block("math", { equation: "", isBlock: true, label: "eq:none" })])
    expect(labels).toEqual([])
  })

  it("still offers code and table labels even when empty", () => {
    const labels = collectBlockLabels([
      block("code", { code: "", label: "code:empty" }),
      block("table", { caption: "", headers: [], rows: [], label: "tab:empty" }),
    ])
    expect(labels.map((l) => l.label)).toEqual(["code:empty", "tab:empty"])
  })

  it("drops figure and code labels when figure labels are disabled", () => {
    // Disabled label families emit `numbering: none` figures, which the
    // compiler refuses to reference ("cannot reference figure without
    // numbering" — ref-labels-wasm.test.ts).
    const blocks = [
      block("section", { heading: "Intro", label: "sec:intro" }),
      block("image", { caption: "", label: "fig:a", _imageId: "img1" }),
      block("mermaid", { caption: "", label: "diag:a", _imageId: "img2" }),
      block("drawing", { caption: "", label: "fig:d", _imageId: "img3" }),
      block("code", { code: "x", label: "code:x" }),
    ]
    const labels = collectBlockLabels(blocks, { headingNumbering: "1.1", figureLabels: false })
    expect(labels.map((l) => l.label)).toEqual(["sec:intro"])
  })

  it("drops table labels when table labels are disabled", () => {
    const labels = collectBlockLabels(
      [block("table", { caption: "", label: "tab:t" })],
      { tableLabels: false },
    )
    expect(labels).toEqual([])
  })

  it("drops math labels when math labels are disabled", () => {
    const labels = collectBlockLabels(
      [block("math", { equation: "x", isBlock: true, label: "eq:x" })],
      { mathLabels: false },
    )
    expect(labels).toEqual([])
  })

  it("keeps section labels when every label family is disabled", () => {
    const blocks = [
      block("section", { heading: "Intro", label: "sec:intro" }),
      block("math", { equation: "x", isBlock: true, label: "eq:x" }),
      block("image", { caption: "", label: "fig:a", _imageId: "img1" }),
    ]
    const labels = collectBlockLabels(blocks, { headingNumbering: "1.1", figureLabels: false, tableLabels: false, mathLabels: false })
    expect(labels.map((l) => l.label)).toEqual(["sec:intro"])
  })
})

describe("emission alignment with renderTemplate", () => {
  it("offers exactly the labels the rendered Typst source emits", () => {
    const blocks = [
      block("section", { heading: "Intro", label: "sec:intro" }),
      block("code", { code: "let x = 1", label: "code:x" }),
      block("image", { caption: "Chart", label: "fig:chart", _imageId: "img1" }),
      block("table", { caption: "Data", label: "tab:data" }),
      block("math", { equation: "x", isBlock: true, label: "eq:x" }),
      block("mermaid", { caption: "Flow", label: "diag:flow", _imageId: "img2" }),
      block("drawing", { caption: "Sketch", label: "fig:sketch", _imageId: "img3" }),
    ]
    const offered = collectBlockLabels(blocks).map((l) => l.label).sort()
    const { source } = renderTemplate("Pin", blocks)
    const emitted = [...source.matchAll(/<([A-Za-z0-9_.:-]+)>/g)].map((m) => m[1]).sort()
    expect(offered).toEqual(emitted)
  })
})
