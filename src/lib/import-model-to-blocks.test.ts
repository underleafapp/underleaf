import { describe, expect, it } from "vitest"
import type { ImportItem, ListImportItem } from "./import-model"
import { importModelToBlocks } from "./import-model-to-blocks"

function heading(text: string, level = 1, page = 1): ImportItem {
  return { kind: "heading", text, level, page, confidence: "high" }
}

function paragraph(text: string, page = 1): ImportItem {
  return { kind: "paragraph", text, page, confidence: "high" }
}

function listItem(ordered: boolean, items: string[], page = 1): ListImportItem {
  return { kind: "list", ordered, items, page, confidence: "high" }
}

function codeItem(code: string, language?: string, page = 1): ImportItem {
  return { kind: "code", code, language, page, confidence: "high" }
}

function mathItem(expression: string, display = true, page = 1): ImportItem {
  return { kind: "math", expression, display, page, confidence: "high" }
}

function tableItem(headers: string[], rows: string[][], page = 1): ImportItem {
  return { kind: "table", headers, rows, page, confidence: "high" }
}

function imageItem(file: File | undefined, opts: { preview?: string; caption?: string } = {}, page = 1): ImportItem {
  return {
    kind: "image",
    x: 10,
    y: 10,
    width: 100,
    height: 50,
    file,
    preview: opts.preview,
    caption: opts.caption,
    page,
    confidence: "high",
  }
}

function quoteItem(text: string, page = 1): ImportItem {
  return { kind: "blockquote", text, page, confidence: "high" }
}

describe("importModelToBlocks", () => {
  it("maps an empty model to no blocks", () => {
    expect(importModelToBlocks([])).toEqual([])
  })

  it("maps a lone paragraph to a section with an empty heading", () => {
    const [block] = importModelToBlocks([paragraph("hello")])
    expect(block).toMatchObject({
      type: "section",
      name: "Section",
      data: { heading: "", content: "hello", level: 1 },
    })
  })

  it("joins consecutive paragraphs with a blank line", () => {
    const [block] = importModelToBlocks([paragraph("one"), paragraph("two")])
    expect(block).toMatchObject({ data: { content: "one\n\ntwo" } })
  })

  it("heading opens a section that absorbs the following prose", () => {
    const [block] = importModelToBlocks([heading("Intro", 2), paragraph("body")])
    expect(block).toMatchObject({
      type: "section",
      name: "Intro",
      data: { heading: "Intro", content: "body", level: 2 },
    })
  })

  it("consecutive headings become separate empty sections", () => {
    const blocks = importModelToBlocks([heading("A"), heading("B", 2)])
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatchObject({ type: "section", data: { heading: "A", content: "" } })
    expect(blocks[1]).toMatchObject({ type: "section", data: { heading: "B", content: "", level: 2 } })
  })

  it("paragraphs before the first heading become their own section", () => {
    const blocks = importModelToBlocks([paragraph("lead"), heading("H"), paragraph("body")])
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatchObject({ type: "section", data: { heading: "", content: "lead" } })
    expect(blocks[1]).toMatchObject({ type: "section", data: { heading: "H", content: "body" } })
  })

  it("skips empty headings without leaving an empty section", () => {
    const blocks = importModelToBlocks([heading("   "), paragraph("body")])
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({ type: "section", data: { heading: "", content: "body" } })
  })

  it("standalone items close the open section and later prose opens a new one", () => {
    const blocks = importModelToBlocks([heading("H"), listItem(false, ["a"]), paragraph("after")])
    expect(blocks).toHaveLength(3)
    expect(blocks[0]).toMatchObject({ type: "section", data: { heading: "H", content: "" } })
    expect(blocks[1]).toMatchObject({ type: "list", name: "List", data: { ordered: false, items: ["a"], start: 1 } })
    expect(blocks[2]).toMatchObject({ type: "section", data: { heading: "", content: "after" } })
  })

  describe("tables", () => {
    it("maps a table with headers and rows", () => {
      const [block] = importModelToBlocks([tableItem(["a", "b"], [["1", "2"]])])
      expect(block).toMatchObject({
        type: "table",
        name: "Table",
        data: { caption: "", headers: ["a", "b"], rows: [["1", "2"]], showHeader: true },
      })
    })

    it("adopts a lone untagged row as the header row", () => {
      const [block] = importModelToBlocks([tableItem([], [["a", "b"]])])
      expect(block).toMatchObject({ data: { headers: ["a", "b"], rows: [], showHeader: true } })
    })

    it("does not steal the first data row when multiple untagged rows exist", () => {
      const [block] = importModelToBlocks([tableItem([], [["a", "b"], ["c", "d"]])])
      expect(block).toMatchObject({ data: { headers: [], rows: [["a", "b"], ["c", "d"]], showHeader: false } })
    })

    it("pads ragged rows to the header column count", () => {
      const [block] = importModelToBlocks([tableItem(["a", "b"], [["1"]])])
      expect(block).toMatchObject({ data: { rows: [["1", ""]] } })
    })

    it("truncates over-wide rows to the header column count", () => {
      const [block] = importModelToBlocks([tableItem(["a", "b"], [["1", "2", "3"]])])
      expect(block).toMatchObject({ data: { rows: [["1", "2"]] } })
    })

    it("drops fully-empty rows", () => {
      const [block] = importModelToBlocks([tableItem(["a"], [["", ""], ["1"]])])
      expect(block).toMatchObject({ data: { rows: [["1"]] } })
    })

    it("trims cells and headers", () => {
      const [block] = importModelToBlocks([tableItem([" a "], [[" 1 "]])])
      expect(block).toMatchObject({ data: { headers: ["a"], rows: [["1"]] } })
    })

    it("skips tables with no columns", () => {
      expect(importModelToBlocks([tableItem([], [])])).toEqual([])
      expect(importModelToBlocks([tableItem([], [["", ""]])])).toEqual([])
    })
  })

  describe("lists", () => {
    it("maps ordered and unordered lists", () => {
      const [ordered] = importModelToBlocks([{ ...listItem(true, ["1", "2"]), start: 3 }])
      expect(ordered).toMatchObject({ type: "list", data: { ordered: true, items: ["1", "2"], start: 3 } })
      const [unordered] = importModelToBlocks([listItem(false, ["a"])])
      expect(unordered).toMatchObject({ type: "list", data: { ordered: false, items: ["a"] } })
    })

    it("trims list items and drops empty ones", () => {
      const [block] = importModelToBlocks([listItem(false, [" a ", "", "b"])])
      expect(block).toMatchObject({ data: { items: ["a", "b"] } })
    })

    it("skips lists with no usable items", () => {
      expect(importModelToBlocks([listItem(false, ["", " "])])).toEqual([])
    })
  })

  describe("code", () => {
    it("maps code with a language", () => {
      const [block] = importModelToBlocks([codeItem("x = 1", "python")])
      expect(block).toMatchObject({ type: "code", name: "Code Block", data: { language: "python", code: "x = 1" } })
    })

    it("defaults to the text language when absent", () => {
      const [block] = importModelToBlocks([codeItem("x = 1")])
      expect(block).toMatchObject({ data: { language: "text" } })
    })

    it("normalizes the language casing", () => {
      const [block] = importModelToBlocks([codeItem("x", "Python ")])
      expect(block).toMatchObject({ data: { language: "python" } })
    })

    it("keeps code whitespace intact and skips empty code", () => {
      const [block] = importModelToBlocks([codeItem("  indented\nnext")])
      expect(block).toMatchObject({ data: { code: "  indented\nnext" } })
      expect(importModelToBlocks([codeItem("  ")])).toEqual([])
    })
  })

  describe("math", () => {
    it("converts LaTeX to Typst", () => {
      const [block] = importModelToBlocks([mathItem("\\frac{a}{b}")])
      expect(block).toMatchObject({
        type: "math",
        name: "Math Equation",
        data: { equation: expect.stringContaining("frac("), isBlock: true, caption: "" },
      })
    })

    it("passes plain Typst-mappable ASCII through", () => {
      const [block] = importModelToBlocks([mathItem("E = mc^2")])
      // The converter letter-spaces multi-letter identifiers (mc → m c);
      // the equation is still valid Typst.
      expect(block).toMatchObject({ type: "math", data: { equation: "E = m c^2" } })
    })

    it("respects the display flag", () => {
      const [block] = importModelToBlocks([mathItem("x", false)])
      expect(block).toMatchObject({ type: "math", data: { isBlock: false } })
    })

    it("demotes math containing a dollar sign to prose", () => {
      const blocks = importModelToBlocks([mathItem("a $ b")])
      expect(blocks).toHaveLength(1)
      expect(blocks[0]).toMatchObject({ type: "section", data: { heading: "", content: "a $ b" } })
    })

    it("demotes math with unbalanced braces", () => {
      const blocks = importModelToBlocks([mathItem("{")])
      expect(blocks).toHaveLength(1)
      expect(blocks[0]).toMatchObject({ type: "section", data: { content: "{" } })
    })

    it("demotes math with unbalanced brackets", () => {
      const blocks = importModelToBlocks([mathItem("x]")])
      expect(blocks).toHaveLength(1)
      expect(blocks[0]).toMatchObject({ type: "section", data: { content: "x]" } })
    })

    it("demotes math with a leftover environment", () => {
      const blocks = importModelToBlocks([mathItem("\\begin{gather}x + y\\end{gather}")])
      expect(blocks).toHaveLength(1)
      expect(blocks[0]).toMatchObject({ type: "section", data: { content: expect.stringContaining("begin") } })
    })

    it("skips empty math entirely", () => {
      expect(importModelToBlocks([mathItem("")])).toEqual([])
    })

    it("folds demoted math into the open heading section", () => {
      const blocks = importModelToBlocks([heading("Eq"), mathItem("a $ b")])
      expect(blocks).toHaveLength(1)
      expect(blocks[0]).toMatchObject({ type: "section", data: { heading: "Eq", content: "a $ b" } })
    })
  })

  describe("images", () => {
    const file = new File(["figure"], "fig.png", { type: "image/png" })

    it("maps an image with a file, preview, and caption", () => {
      const [block] = importModelToBlocks([imageItem(file, { preview: "blob:x", caption: "Fig 1" })])
      expect(block).toMatchObject({
        type: "image",
        name: "Image",
        data: { file, preview: "blob:x", caption: "Fig 1", width: "100%" },
      })
    })

    it("defaults preview and caption when absent", () => {
      const [block] = importModelToBlocks([imageItem(file)])
      expect(block).toMatchObject({ type: "image", data: { preview: "", caption: "" } })
    })

    it("skips images without a rasterized file", () => {
      expect(importModelToBlocks([imageItem(undefined)])).toEqual([])
    })
  })

  describe("blockquote and hr", () => {
    it("maps a blockquote", () => {
      const [block] = importModelToBlocks([quoteItem(" quoted ")])
      expect(block).toMatchObject({
        type: "blockquote",
        name: "Block Quote",
        data: { quote: "quoted", variant: "bordered" },
      })
    })

    it("skips empty blockquotes", () => {
      expect(importModelToBlocks([quoteItem("  ")])).toEqual([])
    })

    it("maps an hr", () => {
      const blocks = importModelToBlocks([{ kind: "hr", page: 1, confidence: "high" }])
      expect(blocks).toHaveLength(1)
      expect(blocks[0]).toMatchObject({ type: "hr", name: "Horizontal Rule", data: {} })
    })
  })

  describe("pagebreaks", () => {
    it("inserts a single break between content-bearing pages", () => {
      const blocks = importModelToBlocks([paragraph("p1", 1), paragraph("p2", 2)])
      expect(blocks).toHaveLength(3)
      expect(blocks[0]).toMatchObject({ type: "section", data: { content: "p1" } })
      expect(blocks[1]).toMatchObject({ type: "pagebreak" })
      expect(blocks[2]).toMatchObject({ type: "section", data: { content: "p2" } })
    })

    it("inserts one break even when a blank page lies between", () => {
      const blocks = importModelToBlocks([paragraph("p1", 1), paragraph("p3", 3)])
      expect(blocks).toHaveLength(3)
      expect(blocks.filter((b) => b.type === "pagebreak")).toHaveLength(1)
    })

    it("does not emit a leading pagebreak when earlier pages are blank", () => {
      const blocks = importModelToBlocks([paragraph("p3", 3)])
      expect(blocks).toHaveLength(1)
      expect(blocks[0]).toMatchObject({ type: "section", data: { content: "p3" } })
    })

    it("does not insert breaks when disabled", () => {
      const blocks = importModelToBlocks([paragraph("p1", 1), paragraph("p2", 2)], { insertPageBreaks: false })
      expect(blocks).toHaveLength(1)
      expect(blocks[0]).toMatchObject({ type: "section", data: { content: "p1\n\np2" } })
    })

    it("closes the open section at a page boundary, splitting the prose", () => {
      const blocks = importModelToBlocks([heading("H", 1, 1), paragraph("para2", 2)])
      expect(blocks).toHaveLength(3)
      expect(blocks[0]).toMatchObject({ type: "section", data: { heading: "H", content: "" } })
      expect(blocks[1]).toMatchObject({ type: "pagebreak" })
      expect(blocks[2]).toMatchObject({ type: "section", data: { heading: "", content: "para2" } })
    })

    it("maps explicit pagebreak items", () => {
      const blocks = importModelToBlocks([
        paragraph("p1", 1),
        { kind: "pagebreak", page: 1, confidence: "high" },
        paragraph("p2", 1),
      ])
      expect(blocks).toHaveLength(3)
      expect(blocks[1]).toMatchObject({ type: "pagebreak", name: "Page Break" })
    })

    it("sorts items by page defensively", () => {
      const blocks = importModelToBlocks([paragraph("p2", 2), paragraph("p1", 1)])
      expect(blocks).toHaveLength(3)
      expect(blocks[0]).toMatchObject({ type: "section", data: { content: "p1" } })
      expect(blocks[1]).toMatchObject({ type: "pagebreak" })
      expect(blocks[2]).toMatchObject({ type: "section", data: { content: "p2" } })
    })
  })

  describe("defensive clamps", () => {
    it("caps accumulated section content", () => {
      const blocks = importModelToBlocks(
        Array.from({ length: 6 }, () => paragraph("x".repeat(20_000), 1)),
      )
      expect(blocks).toHaveLength(1)
      const content = (blocks[0].data as { content: string }).content
      expect(content.length).toBe(100_000)
    })

    it("truncates over-long paragraphs", () => {
      const [block] = importModelToBlocks([paragraph("x".repeat(25_000))])
      expect(block).toMatchObject({ type: "section" })
      expect((block.data as { content: string }).content.length).toBe(20_000)
    })

    it("clamps out-of-range heading levels", () => {
      const blocks = importModelToBlocks([heading("H", 99)])
      expect(blocks[0]).toMatchObject({ type: "section", data: { level: 6 } })
    })
  })
})
