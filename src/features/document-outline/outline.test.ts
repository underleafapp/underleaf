import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  extractDocumentOutline,
  extractHeadingIds,
  findOutlineTarget,
  scrollToOutlineTarget,
} from "./outline"

describe("document outline", () => {
  it("extracts stable titles and heading ids from Plate blocks", () => {
    const nodes = [
      { id: "intro", type: "h1", children: [{ text: "Introduction" }] },
      { id: "code", type: "code_block", lang: "ts", children: [{ text: "const x = 1" }] },
      { id: "body", type: "p", children: [{ text: "A paragraph" }] },
    ]

    expect(extractHeadingIds(nodes)).toEqual(["intro"])
    expect(extractDocumentOutline(nodes)).toEqual([
      { title: "Introduction", url: "#intro", depth: 2 },
      { title: "Code (ts)", url: "#code", depth: 3 },
      { title: "A paragraph", url: "#body", depth: 2 },
    ])
  })

  it("provides a document-start fallback for empty-text blocks", () => {
    expect(extractDocumentOutline([{ id: "first", type: "p", children: [{ text: "" }] }])).toEqual([
      { title: "Document start", url: "#first", depth: 2 },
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
