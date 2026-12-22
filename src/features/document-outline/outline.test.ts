import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  extractDocumentOutline,
  extractHeadingIds,
  extractStructuredOutline,
  findOutlineTarget,
  scrollToOutlineTarget,
} from "./outline"

describe("document outline", () => {
  it("maps headings and the objects under them, leaving running text out", () => {
    const nodes = [
      { id: "t", type: "h1", children: [{ text: "Title" }] },
      { id: "p", type: "p", children: [{ text: "Body text" }] },
      { id: "m", type: "h2", children: [{ text: "Method" }] },
      { id: "tb", type: "table", children: [] },
      { id: "br", type: "pagebreak", children: [{ text: "" }] },
    ]
    expect(extractStructuredOutline(nodes)).toEqual([
      { title: "Title", url: "#t", level: 0, kind: "heading" },
      { title: "Method", url: "#m", level: 1, kind: "heading" },
      { title: "Table", url: "#tb", level: 2, kind: "object" },
    ])
  })

  it("tells tables, code and charts apart by what they say, with the number the page prints", () => {
    const row = (...cells: string[]) => ({ type: "tr", children: cells.map((text) => ({ type: "td", children: [{ type: "p", children: [{ text }] }] })) })
    const nodes = [
      { id: "a", type: "table", children: [row("Site", "Before", "After"), row("Clinic A", "7", "14")] },
      { id: "b", type: "table", caption: [{ text: "Results by site" }], children: [row("Site")] },
      { id: "c", type: "code_block", lang: "python", children: [{ type: "code_line", children: [{ text: "" }] }, { type: "code_line", children: [{ text: "def mean(xs):" }] }] },
      { id: "d", type: "chart", datasets: [{ label: "mmHg", data: [1] }], children: [{ text: "" }] },
      { id: "e", type: "equation", children: [{ text: "" }] },
    ]
    expect(extractStructuredOutline(nodes, (id) => ({ b: "Table 1", e: "Equation 1" })[id]).map((item) => item.title)).toEqual([
      "Table: Site, Before, After",
      "Table 1: Results by site",
      "Code: def mean(xs):",
      "Chart: mmHg",
      "Equation 1",
    ])
  })

  it("extracts stable titles and heading ids from Plate blocks", () => {
    const nodes = [
      { id: "intro", type: "h1", children: [{ text: "Introduction" }] },
      { id: "code", type: "code_block", lang: "ts", children: [{ text: "const x = 1" }] },
      { id: "body", type: "p", children: [{ text: "A paragraph" }] },
    ]

    expect(extractHeadingIds(nodes)).toEqual(["intro"])
    expect(extractDocumentOutline(nodes)).toEqual([
      { title: "Introduction", url: "#intro", depth: 2 },
      { title: "Code: const x = 1", url: "#code", depth: 3 },
      { title: "A paragraph", url: "#body", depth: 2 },
    ])
  })

  it("provides a document-start fallback for empty-text blocks", () => {
    expect(extractDocumentOutline([{ id: "first", type: "p", children: [{ text: "" }] }])).toEqual([
      { title: "Document start", url: "#first", depth: 2 },
    ])
  })

  it("labels theorem-like blocks by kind and title", () => {
    expect(extractDocumentOutline([
      { id: "a", type: "theorem", kind: "lemma", title: "A key step in the main argument", children: [{ type: "p", children: [{ text: "x" }] }] },
      { id: "b", type: "theorem", kind: "proof", children: [{ type: "p", children: [{ text: "x" }] }] },
    ])).toEqual([
      { title: "Lemma: A key step in the main a…", url: "#a", depth: 3 },
      { title: "Proof", url: "#b", depth: 3 },
    ])
  })

  it("derives specialized labels from the shared node boundary", () => {
    expect(extractDocumentOutline([
      { type: "callout", children: [{ text: "A message that is deliberately longer than the label" }] },
      { type: "equation", texExpression: "x^2 + y^2", children: [{ text: "" }] },
      { type: "img", alt: "Architecture", children: [{ text: "" }] },
      { type: "toc", children: [{ text: "" }] },
    ])).toEqual([
      { title: "Callout: A message that is delibe…", url: "#block-0", depth: 3 },
      { title: "Equation", url: "#block-1", depth: 3 },
      { title: "Image: Architecture", url: "#block-2", depth: 3 },
      { title: "Table of Contents", url: "#block-3", depth: 2 },
    ])
  })

  describe("browser target navigation", () => {
    beforeEach(() => {
      document.body.innerHTML = '<div id="block-heading-id"></div>'
      const target = document.getElementById("block-heading-id") as HTMLElement
      target.scrollIntoView = vi.fn()
    })

    it("resolves legacy block-prefixed ids and scrolls them", () => {
      expect(findOutlineTarget("#heading-id")?.id).toBe("block-heading-id")
      expect(scrollToOutlineTarget("#heading-id")?.id).toBe("block-heading-id")
      expect(document.getElementById("block-heading-id")?.scrollIntoView).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
      })
    })
  })
})
