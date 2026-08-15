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

  it("collects labels from every label-supporting block type", () => {
    const blocks = [
      block("section", { heading: "Intro", label: "sec:intro" }),
      block("code", { code: "x", label: "code:x" }),
      block("image", { caption: "Chart", label: "fig:chart" }),
      block("table", { caption: "Data", label: "tab:data" }),
      block("math", { equation: "x", label: "eq:x" }),
      block("mermaid", { caption: "Flow", label: "diag:flow" }),
      block("drawing", { caption: "Sketch", label: "fig:sketch" }),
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
    const labels = collectBlockLabels([block("image", { caption: "Chart", label: "fig:chart" })])
    expect(labels[0].description).toBe("Chart")
  })

  it("omits the description when heading or caption is missing", () => {
    const labels = collectBlockLabels([
      block("section", { heading: "", label: "sec:a" }),
      block("image", { caption: "", label: "fig:b" }),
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
})