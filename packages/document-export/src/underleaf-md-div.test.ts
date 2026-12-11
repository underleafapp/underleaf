import { describe, expect, it } from "vitest"
import { canonicalBlock } from "./underleaf-md-compare"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"
import { formatDivAttributes, parseDivAttributes } from "./underleaf-md-div"

type Node = Record<string, unknown>
const text = (value: string, marks: Record<string, unknown> = {}) => ({ text: value, ...marks })
const para = (id: string, ...children: unknown[]) => ({ id, type: "p", children })

function roundTrip(content: unknown[]) {
  const blocks = codec.serializeBlocks(content)
  expect(blocks.map((block) => block.fenced)).toEqual(content.map(() => false))
  const markdown = codec.serialize(content)
  const back = codec.parse(markdown).content as unknown[]
  expect(back.map(canonicalBlock)).toEqual(content.map(canonicalBlock))
  return markdown
}

describe("div attributes", () => {
  it("parses every container kind and rejects keys that do not belong to it", () => {
    expect(parseDivAttributes('.callout #c variant="tip" icon="💡" title="Heads up"')).toEqual({ kind: "callout", id: "c", variant: "tip", icon: "💡", title: "Heads up" })
    expect(parseDivAttributes(".columns #row")).toEqual({ kind: "columns", id: "row" })
    expect(parseDivAttributes('.column width="50%"')).toEqual({ kind: "column", width: "50%" })
    expect(parseDivAttributes('.lemma title="Key"')).toEqual({ kind: "lemma", title: "Key" })
    expect(parseDivAttributes('.callout variant="purple"')).toBeNull()
    expect(parseDivAttributes('.columns width="50%"')).toBeNull()
    expect(parseDivAttributes('.theorem variant="tip"')).toBeNull()
    expect(parseDivAttributes('.callout title="a" title="b"')).toBeNull()
    expect(parseDivAttributes('.callout title=""')).toBeNull()
    expect(parseDivAttributes(".toggle")).toBeNull()
  })

  it("writes keys in one fixed order", () => {
    expect(formatDivAttributes({ kind: "callout", id: "c", title: "T", icon: "💡", variant: "warning" })).toBe('{.callout #c variant="warning" icon="💡" title="T"}')
  })
})

describe("callouts in Underleaf Markdown", () => {
  it("round trips a callout as the editor makes it, holding its text directly", () => {
    const callout = { id: "c1", type: "callout", variant: "warning", icon: "⚠️", children: [text("Back up "), text("first", { bold: true }), text(".")] }
    const markdown = roundTrip([callout])
    expect(markdown).toBe('::: {.callout #c1 variant="warning" icon="⚠️"}\nBack up **first**.\n:::')
  })

  it("round trips a callout of several blocks and an empty one", () => {
    const blocks = { id: "c2", type: "callout", title: "Steps", children: [para("c2a", text("First.")), { id: "c2b", type: "p", indent: 1, listStyleType: "decimal", children: [text("Then this.")] }] }
    const empty = { id: "c3", type: "callout", variant: "note", children: [text("")] }
    roundTrip([blocks, empty])
  })

  it("reads an agent's callout with one paragraph as direct text", () => {
    const [node] = codec.parse('::: {.callout variant="tip"}\nUse **one** idea per callout.\n:::').content as Node[]
    expect(node).toMatchObject({ type: "callout", variant: "tip", children: [text("Use "), text("one", { bold: true }), text(" idea per callout.")] })
  })

  it("keeps a callout with settings it cannot spell as a JSON fence", () => {
    const odd = [
      { id: "x1", type: "callout", backgroundColor: "#fff", children: [text("a")] },
      { id: "x2", type: "callout", variant: "purple", children: [text("a")] },
      { id: "x3", type: "callout", children: [{ type: "p", children: [text("one block")] }] },
      { id: "x4", type: "callout", children: [{ id: "x4c", type: "column", children: [para("x4p", text("a"))] }] },
      { id: "x5", type: "callout", icon: "", children: [text("a")] },
    ]
    expect(codec.serializeBlocks(odd).map((block) => block.fenced)).toEqual([true, true, true, true, true])
  })
})

describe("columns in Underleaf Markdown", () => {
  const row = {
    id: "row",
    type: "column_group",
    children: [
      { id: "col-a", type: "column", width: "66.67%", children: [{ id: "h", type: "h3", children: [text("Left")] }, para("pa", text("Wide side."))] },
      { id: "col-b", type: "column", width: "33.33%", children: [{ id: "cb", type: "callout", variant: "tip", children: [text("Aside")] }] },
    ],
  }

  it("round trips a row of columns, a callout nested inside", () => {
    const markdown = roundTrip([row])
    expect(markdown).toContain('::: {.columns #row}\n::: {.column #col-a width="66.67%"}\n### Left {#h}')
  })

  it("reads columns an agent writes without IDs", () => {
    const [node] = codec.parse('::: {.columns}\n::: {.column width="50%"}\nLeft\n:::\n\n::: {.column width="50%"}\nRight\n:::\n:::').content as Node[]
    expect(node).toMatchObject({ type: "column_group", children: [{ type: "column", width: "50%", children: [{ type: "p", children: [text("Left")] }] }, { type: "column", width: "50%" }] })
  })

  it("reports a column outside a row and a row with stray blocks", () => {
    expect(codec.parse("::: {.column}\nAlone\n:::").diagnostics).toContainEqual(expect.objectContaining({ code: "markdown-div-invalid" }))
    const stray = codec.parse("::: {.columns}\nNot a column\n:::")
    expect(stray.diagnostics).toContainEqual(expect.objectContaining({ code: "markdown-div-invalid" }))
  })

  it("falls back to a JSON fence for rows it cannot spell", () => {
    const odd = [
      { id: "r1", type: "column_group", layout: "x", children: row.children },
      { id: "r2", type: "column_group", children: [para("r2p", text("not a column"))] },
      { id: "r3", type: "column_group", children: [{ id: "r3c", type: "column", width: 50, children: [para("r3p", text("a"))] }] },
      { id: "r4", type: "column_group", children: [{ id: "r4c", type: "column", children: [row] }] },
    ]
    expect(codec.serializeBlocks(odd).map((block) => block.fenced)).toEqual([true, true, true, true])
  })
})
