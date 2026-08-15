import { describe, it, expect } from "vitest"
import { collectBlockLabels } from "./block-labels"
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
    const labels = collectBlockLabels(blocks)
    expect(labels).toHaveLength(7)
    expect(labels.map((l) => l.label)).toEqual([
      "code:x", "diag:flow", "eq:x", "fig:chart", "fig:sketch", "sec:intro", "tab:data",
    ])
  })

  it("uses the section heading as description", () => {
    const labels = collectBlockLabels([block("section", { heading: "Intro", label: "sec:intro" })])
    expect(labels[0].description).toBe("Intro")
  })

  it("uses the caption as description for figure-like blocks", () => {
    const labels = collectBlockLabels([block("image", { caption: "Chart", label: "fig:chart", _imageId: "img1" })])
    expect(labels[0].description).toBe("Chart")
  })

  it("omits the description when heading or caption is missing", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "", content: "x", label: "sec:a" }),
      block("image", { caption: "", label: "fig:b", _imageId: "img1" }),
      block("code", { code: "x", label: "code:x" }),
    ])
    expect(labels.map((l) => l.description)).toEqual([undefined, undefined, undefined])
  })

  it("ignores blocks without a label", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "Intro" }),
      block("cover", { title: "T" }),
      block("ref", { target: "sec:intro" }),
    ])
    expect(labels).toEqual([])
  })

  it("sanitizes labels to match Typst emission", () => {
    const labels = collectBlockLabels([block("section", { heading: "Intro", label: "My Section!" })])
    expect(labels[0].label).toBe("My-Section")
  })

  it("ignores whitespace-only labels", () => {
    const labels = collectBlockLabels([block("section", { heading: "Intro", label: "   " })])
    expect(labels).toEqual([])
  })

  it("dedupes labels that collide after sanitization", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "A", label: "my section" }),
      block("section", { heading: "B", label: "my-section" }),
    ])
    expect(labels).toHaveLength(1)
    expect(labels[0].label).toBe("my-section")
  })

  it("excludes disabled blocks", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "Hidden", label: "sec:hidden" }, { disabled: true }),
      block("section", { heading: "Visible", label: "sec:visible" }),
    ])
    expect(labels.map((l) => l.label)).toEqual(["sec:visible"])
  })

  it("sorts labels alphabetically", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "Z", label: "z:sec" }),
      block("section", { heading: "A", label: "a:sec" }),
      block("section", { heading: "M", label: "m:sec" }),
    ])
    expect(labels.map((l) => l.label)).toEqual(["a:sec", "m:sec", "z:sec"])
  })

  it("excludes empty sections whose label is never emitted", () => {
    const labels = collectBlockLabels([block("section", { heading: "", content: "", label: "sec:empty" })])
    expect(labels).toEqual([])
  })

  it("includes sections with content-only bodies", () => {
    const labels = collectBlockLabels([block("section", { heading: "", content: "Body text", label: "sec:body" })])
    expect(labels.map((l) => l.label)).toEqual(["sec:body"])
  })

  it("includes sections with a background color and no content", () => {
    const labels = collectBlockLabels([block("section", { heading: "", content: "", backgroundColor: "#f0f0f0", label: "sec:bg" })])
    expect(labels.map((l) => l.label)).toEqual(["sec:bg"])
  })

  it("excludes decorative sections that plain blocks cannot be referenced", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "Deco", variant: "decorative", content: "", label: "sec:deco" }),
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
})