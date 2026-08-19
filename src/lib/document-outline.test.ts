import { describe, expect, it } from "vitest"
import { buildDocumentOutline, filterDocumentOutline, flattenDocumentOutline, getOutlineTitle } from "./document-outline"
import type { Block } from "@/types/block"

const block = (id: string, type: Block["type"], data: Record<string, unknown> = {}, name?: string): Block => ({
  id,
  type,
  data: data as Block["data"],
  name,
})

describe("document outline", () => {
  it("nests blocks under the nearest section and respects heading levels", () => {
    const tree = buildDocumentOutline([
      block("cover", "cover", { title: "Report" }),
      block("intro", "section", { heading: "Introduction", level: 1 }),
      block("code", "code", { code: "x" }),
      block("detail", "section", { heading: "Details", level: 2 }),
      block("math", "math", { equation: "x" }),
      block("end", "section", { heading: "Conclusion", level: 1 }),
    ])

    expect(tree.map((node) => node.id)).toEqual(["cover", "intro", "end"])
    expect(tree[1].children.map((node) => node.id)).toEqual(["code", "detail"])
    expect(tree[1].children[1].children.map((node) => node.id)).toEqual(["math"])
  })

  it("clamps malformed section levels and uses useful title fallbacks", () => {
    const tree = buildDocumentOutline([
      block("high", "section", { heading: "", level: 99 }),
      block("named", "image", { caption: "Caption" }, "Hero image"),
      block("low", "section", { heading: "Low", level: -3 }),
    ])

    expect(tree[0].level).toBe(6)
    expect(tree[0].children[0].title).toBe("Hero image")
    expect(tree[1].level).toBe(1)
    expect(getOutlineTitle(block("empty", "code"))).toBe("Code Block")
  })

  it("prefers semantic titles over automatically assigned default names", () => {
    const section = block("section", "section", { heading: "Real heading" }, "Section")
    expect(getOutlineTitle(section)).toBe("Real heading")
    expect(getOutlineTitle({ ...section, name: "Custom label" })).toBe("Custom label")
  })

  it("treats appendices as level-one structural nodes", () => {
    const tree = buildDocumentOutline([
      block("section", "section", { heading: "Body", level: 1 }),
      block("code", "code"),
      block("appendix", "appendix", { title: "Appendix A" }),
      block("table", "table", { caption: "Data" }),
    ])
    expect(tree.map((node) => node.id)).toEqual(["section", "appendix"])
    expect(tree[0].children.map((node) => node.id)).toEqual(["code"])
    expect(tree[1].children.map((node) => node.id)).toEqual(["table"])
  })

  it("keeps ancestors of search matches and expands filtered results", () => {
    const tree = buildDocumentOutline([
      block("parent", "section", { heading: "Overview", level: 1 }),
      block("child", "section", { heading: "Deployment", level: 2 }),
      block("chart", "barchart", { title: "Revenue" }),
    ])
    const filtered = filterDocumentOutline(tree, "revenue")

    expect(filtered[0].id).toBe("parent")
    expect(filtered[0].children[0].id).toBe("child")
    expect(filtered[0].children[0].children[0].id).toBe("chart")
    expect(flattenDocumentOutline(filtered, new Set(["parent"])).map(({ node }) => node.id)).toEqual(["parent"])
    expect(flattenDocumentOutline(filtered).map(({ node }) => node.id)).toEqual(["parent", "child", "chart"])
  })

  it("excludes unrelated descendants when a section itself matches", () => {
    const tree = buildDocumentOutline([
      block("parent", "section", { heading: "Overview", level: 1 }),
      block("code", "code", { code: "" }),
    ])
    expect(filterDocumentOutline(tree, "overview")[0].children).toEqual([])
  })

  it("searches semantic content even when it is not the display title", () => {
    const tree = buildDocumentOutline([block("section", "section", { heading: "Overview", content: "Launch checklist" })])
    expect(filterDocumentOutline(tree, "checklist")[0].id).toBe("section")
  })

  it("searches nested and block-specific content", () => {
    const tree = buildDocumentOutline([
      block("list", "list", { ordered: false, items: ["Nested launch item"] }),
      block("table", "table", { headers: ["Region"], rows: [["Andromeda"]] }),
      block("diagram", "mermaid", { source: "graph TD; Client-->Gateway" }),
      block("quote", "blockquote", { quote: "Clarity compounds", citation: "Ada" }),
      block("definition", "definition", { term: "Latency", definition: "Round-trip delay" }),
      block("project", "project", { name: "Atlas", bullets: ["Cut deploy time"] }),
      block("sources", "bibliography", { entries: [{ key: "one", title: "Systems", author: "Lovelace", year: "1843" }] }),
    ])

    expect(filterDocumentOutline(tree, "launch item")[0].id).toBe("list")
    expect(filterDocumentOutline(tree, "andromeda")[0].id).toBe("table")
    expect(filterDocumentOutline(tree, "gateway")[0].id).toBe("diagram")
    expect(filterDocumentOutline(tree, "clarity compounds")[0].id).toBe("quote")
    expect(filterDocumentOutline(tree, "round-trip")[0].id).toBe("definition")
    expect(filterDocumentOutline(tree, "deploy time")[0].id).toBe("project")
    expect(filterDocumentOutline(tree, "lovelace")[0].id).toBe("sources")
  })

  it("indexes deeply nested forward-compatible data without overflowing the stack", () => {
    const data: Record<string, unknown> = {}
    let cursor = data
    for (let depth = 0; depth < 50_000; depth += 1) {
      const nested: Record<string, unknown> = {}
      cursor.nested = nested
      cursor = nested
    }
    cursor.content = "Deeply preserved content"

    const tree = buildDocumentOutline([block("future", "section", data)])
    expect(filterDocumentOutline(tree, "deeply preserved")[0].id).toBe("future")
  })
})
