import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { collectTitleSnippets, isDefaultTitle, maybeAutoTitle, MAX_SNIPPET_CHARS } from "@/lib/auto-title"
import type { Block, BlockType } from "@/types/block"
import { getDefaultData } from "@/types/block"

function makeBlock(type: BlockType, dataOverrides: Record<string, unknown> = {}): Block {
  return {
    id: `block-${type}-${Math.random().toString(36).slice(2)}`,
    type,
    data: { ...getDefaultData(type), ...dataOverrides } as Block["data"],
  }
}

describe("isDefaultTitle", () => {
  it("treats empty titles as default", () => {
    expect(isDefaultTitle("")).toBe(true)
    expect(isDefaultTitle("   ")).toBe(true)
  })

  it("treats placeholder titles as default", () => {
    expect(isDefaultTitle("Untitled Document")).toBe(true)
    expect(isDefaultTitle("Document 5")).toBe(true)
    expect(isDefaultTitle("untitled")).toBe(true)
    expect(isDefaultTitle("Untitled")).toBe(true)
    expect(isDefaultTitle("DOCUMENT 12")).toBe(true)
  })

  it("treats real titles as non-default", () => {
    expect(isDefaultTitle("My Essay")).toBe(false)
    expect(isDefaultTitle("Report on Quantum Computing")).toBe(false)
    expect(isDefaultTitle("Documentation Guide")).toBe(false)
    expect(isDefaultTitle("Documentation")).toBe(false)
    expect(isDefaultTitle("The Document")).toBe(false)
  })
})

describe("collectTitleSnippets", () => {
  it("returns nothing for empty or content-less blocks", () => {
    expect(collectTitleSnippets([])).toEqual([])
    const blocks = [
      makeBlock("section", { heading: "", content: "" }),
      makeBlock("code", { code: "" }),
      makeBlock("math", { equation: "" }),
      makeBlock("image", { description: "" }),
      makeBlock("hr"),
      makeBlock("shape"),
    ]
    expect(collectTitleSnippets(blocks)).toEqual([])
  })

  it("collects text from sections, code, math, quotes, callouts, definitions, appendices and covers", () => {
    const blocks = [
      makeBlock("cover", { title: "Quantum Entanglement" }),
      makeBlock("section", { heading: "Introduction", content: "We explore entanglement." }),
      makeBlock("code", { code: "def main(): pass" }),
      makeBlock("math", { equation: "E = mc^2" }),
      makeBlock("blockquote", { quote: "To be or not to be" }),
      makeBlock("callout", { content: "Remember to cite sources" }),
      makeBlock("definition", { term: "Entropy", definition: "A measure of disorder" }),
      makeBlock("appendix", { title: "Extra", content: "Supplemental material" }),
    ]
    const snippets = collectTitleSnippets(blocks, 8)
    expect(snippets.map((s) => s.kind)).toEqual(Array(8).fill("text"))
    expect(snippets[0].text).toBe("Quantum Entanglement")
    expect(snippets[1].text).toContain("Introduction")
    expect(snippets[1].text).toContain("We explore entanglement.")
    expect(snippets[2].text).toBe("def main(): pass")
    expect(snippets[3].text).toBe("E = mc^2")
  })

  it("skips blocks without text-bearing fields", () => {
    const blocks = [
      makeBlock("barchart", { title: "Chart Title" }),
      makeBlock("table", { caption: "Data" }),
      makeBlock("toc"),
      makeBlock("pagebreak"),
      makeBlock("contact", { name: "Jane" }),
    ]
    expect(collectTitleSnippets(blocks)).toEqual([])
  })

  it("includes image descriptions with kind image and skips images without descriptions", () => {
    const blocks = [
      makeBlock("image", { description: "Bar chart of quarterly revenue" }),
      makeBlock("image", { description: "" }),
      makeBlock("image", {}),
    ]
    const snippets = collectTitleSnippets(blocks)
    expect(snippets).toEqual([{ kind: "image", text: "Bar chart of quarterly revenue" }])
  })

  it("skips disabled blocks", () => {
    const blocks = [
      { ...makeBlock("section", { heading: "Disabled heading", content: "" }), disabled: true },
      makeBlock("section", { heading: "Enabled heading", content: "" }),
    ]
    const snippets = collectTitleSnippets(blocks)
    expect(snippets).toHaveLength(1)
    expect(snippets[0].text).toBe("Enabled heading")
  })

  it("caps at 5 snippets in document order", () => {
    const blocks = Array.from({ length: 8 }, (_, i) => makeBlock("section", { heading: `Heading ${i + 1}`, content: "" }))
    const snippets = collectTitleSnippets(blocks)
    expect(snippets).toHaveLength(5)
    expect(snippets.map((s) => s.text)).toEqual(["Heading 1", "Heading 2", "Heading 3", "Heading 4", "Heading 5"])
  })

  it("respects a custom max", () => {
    const blocks = Array.from({ length: 4 }, (_, i) => makeBlock("section", { heading: `H${i}`, content: "" }))
    expect(collectTitleSnippets(blocks, 2)).toHaveLength(2)
  })

  it("truncates long snippets to MAX_SNIPPET_CHARS", () => {
    const long = "a".repeat(1000)
    const [snippet] = collectTitleSnippets([makeBlock("section", { heading: long, content: "" })])
    expect(snippet!.text.length).toBeLessThanOrEqual(MAX_SNIPPET_CHARS)
    expect(snippet!.text).toMatch(/…$/)
  })
})

describe("maybeAutoTitle", () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("returns null without calling the API when there are no snippets", async () => {
    const result = await maybeAutoTitle([makeBlock("section", { heading: "", content: "" })])
    expect(result).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("returns the generated title on success", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ title: "Quantum Computing" }) })
    const result = await maybeAutoTitle([makeBlock("section", { heading: "Entanglement", content: "" })])
    expect(result).toBe("Quantum Computing")
  })

  it("returns null for a blank generated title", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ title: "   " }) })
    const result = await maybeAutoTitle([makeBlock("section", { heading: "Entanglement", content: "" })])
    expect(result).toBeNull()
  })

  it("returns null when the response shape is unexpected", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ title: 42 }) })
    const result = await maybeAutoTitle([makeBlock("section", { heading: "Entanglement", content: "" })])
    expect(result).toBeNull()
  })

  it("returns null on non-OK responses", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 })
    const result = await maybeAutoTitle([makeBlock("section", { heading: "Entanglement", content: "" })])
    expect(result).toBeNull()
  })

  it("returns null when fetch throws", async () => {
    fetchMock.mockRejectedValue(new Error("network down"))
    const result = await maybeAutoTitle([makeBlock("section", { heading: "Entanglement", content: "" })])
    expect(result).toBeNull()
  })

  it("posts snippets to /api/title and forwards the abort signal", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ title: "Quantum Computing" }) })
    const signal = new AbortController().signal
    await maybeAutoTitle([makeBlock("image", { description: "A diagram" })], { signal })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(new URL(url as string).pathname).toBe("/api/title")
    expect((init as RequestInit).method).toBe("POST")
    expect((init as RequestInit).signal).toBe(signal)
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body).toEqual({ snippets: [{ kind: "image", text: "A diagram" }] })
  })
})
