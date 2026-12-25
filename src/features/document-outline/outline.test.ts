import { beforeEach, describe, expect, it, vi } from "vitest"
import {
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
