import { describe, expect, it } from "vitest"
import { designIssues, enforceAgentDesignPolicy } from "./design-policy"
import type { NativeDocumentState } from "./operations"

const text = (value: string, marks: Record<string, unknown> = {}) => ({ text: value, ...marks })
const p = (id: string, ...children: unknown[]) => ({ id, type: "p", children: children.length ? children : [text("")] })
const h = (level: number, id: string, value: string) => ({ id, type: `h${level}`, children: [text(value)] })
const state = (content: unknown[], publishing: Record<string, unknown> = {}): NativeDocumentState => ({ content: content as NativeDocumentState["content"], title: "T", publishing, variables: [] })
const codes = (diagnostics: Array<{ code: string }>) => diagnostics.map((diagnostic) => diagnostic.code)

describe("enforceAgentDesignPolicy", () => {
  it("drops hand styling an agent adds and says where the look comes from", () => {
    const before = state([p("a", text("Hello"))])
    const after = state([
      { id: "a", type: "p", fontFamily: "Comic Sans", fontSize: 30, children: [text("Hello", { color: "#ff0000", bold: true, fontSize: "40px" })] },
      { id: "c", type: "callout", variant: "info", backgroundColor: "#ff00ff", children: [p("c-p", text("Note"))] },
    ])
    const { state: result, diagnostics } = enforceAgentDesignPolicy(before, after)
    expect(result.content[0]).toEqual({ id: "a", type: "p", children: [{ text: "Hello", bold: true }] })
    expect(result.content[1]).toEqual({ id: "c", type: "callout", variant: "info", children: [p("c-p", text("Note"))] })
    expect(codes(diagnostics)).toEqual(["design-style-dropped", "design-style-dropped"])
    expect(diagnostics[0]!.message).toContain("theme (classic")
    expect(diagnostics[0]!.path).toEqual(["a"])
  })

  it("keeps styling a person already applied to the block", () => {
    const styled = { id: "a", type: "p", children: [text("Red", { color: "#ff0000" }), text(" plain")] }
    const before = state([styled])
    const after = state([{ ...styled, children: [text("Red", { color: "#ff0000" }), text(" plain, edited")] }])
    const { state: result, diagnostics } = enforceAgentDesignPolicy(before, after)
    expect(result).toBe(after)
    expect(diagnostics).toEqual([])
  })

  it("leaves unchanged blocks alone even when they carry styling", () => {
    const styled = { id: "a", type: "p", fontSize: 30, children: [text("Big")] }
    const { state: result } = enforceAgentDesignPolicy(state([styled]), state([styled, p("b", text("New"))]))
    expect(result.content[0]).toEqual(styled)
  })

  it("only allows chart palette tokens", () => {
    const chart = (datasets: unknown[]) => ({ id: "ch", type: "barchart", chartType: "pie", labels: ["a", "b"], datasets, children: [text("")] })
    const { state: hex, diagnostics } = enforceAgentDesignPolicy(state([]), state([chart([{ data: [1, 2], color: "#123456", colors: ["red", "series-2"] }])]))
    expect((hex.content[0] as { datasets: unknown[] }).datasets).toEqual([{ data: [1, 2] }])
    expect(diagnostics[0]!.message).toContain("chart color")
    const { state: tokens, diagnostics: none } = enforceAgentDesignPolicy(state([]), state([chart([{ data: [1, 2], color: "Accent", colors: ["series-1", "series-2"] }])]))
    expect((tokens.content[0] as { datasets: unknown[] }).datasets).toEqual([{ data: [1, 2], color: "Accent", colors: ["series-1", "series-2"] }])
    expect(none).toEqual([])
  })

  it("drops mermaid themes", () => {
    const { state: result } = enforceAgentDesignPolicy(state([]), state([{ id: "m", type: "mermaid", source: "graph TD\n A-->B", theme: "forest", children: [text("")] }]))
    expect(result.content[0]).not.toHaveProperty("theme")
  })

  it("collapses agent-written spacer runs but not a person's", () => {
    const before = state([p("x"), p("y"), h(1, "h", "Title")])
    const after = state([p("x"), p("y"), h(1, "h", "Title"), p("n1"), p("n2"), p("n3"), { id: "b1", type: "pagebreak", children: [text("")] }, { id: "b2", type: "pagebreak", children: [text("")] }, p("end", text("Body"))])
    const { state: result, diagnostics } = enforceAgentDesignPolicy(before, after)
    expect(result.content.map((node) => node.id)).toEqual(["x", "y", "h", "n1", "b1", "end"])
    expect(codes(diagnostics)).toEqual(["design-spacing-collapsed"])
  })

  it("clamps legacy body size and leading", () => {
    const { state: result, diagnostics } = enforceAgentDesignPolicy(state([], { fontSize: 11 }), state([], { fontSize: 22, lineSpacing: 0.6 }))
    expect(result.publishing).toEqual({ fontSize: 14, lineSpacing: 1 })
    expect(codes(diagnostics)).toEqual(["design-publishing-clamped"])
  })
})

describe("designIssues", () => {
  it("is quiet on a well-formed document", () => {
    const content = [h(1, "a", "Overview"), p("b", text("Body text.")), h(2, "c", "Detail"), p("d", text("More."))]
    expect(designIssues(content, {})).toEqual([])
  })

  it("flags heading structure problems", () => {
    const content = [h(1, "a", "1. Intro"), h(3, "b", "Deep"), p("x", text("Body")), h(2, "c", ""), h(2, "d", "🚀 Launch")]
    expect(designIssues(content, { headingNumbering: "1" }).map((issue) => [issue.code, issue.path?.[0]])).toEqual([
      ["design-manual-numbering", "a"],
      ["design-heading-skip", "b"],
      ["design-empty-heading", "c"],
      ["design-heading-emoji", "d"],
      ["design-empty-section", "d"],
    ])
  })

  it("flags shouting, walls of text, literal markup and overloaded figures", () => {
    const content = [
      p("caps", text("THIS IS A VERY LOUD PARAGRAPH THAT KEEPS GOING AND GOING")),
      p("bold", text("Everything in this paragraph is bold so nothing stands out to a reader at all, not even the point.", { bold: true })),
      p("wall", text("word ".repeat(400))),
      p("html", text('Hello <span style="color:red">red</span>')),
      p("code", text("<div>fine in code</div>", { code: true })),
      { id: "pie", type: "barchart", chartType: "pie", labels: ["a", "b", "c", "d", "e", "f", "g", "h"], datasets: [{ data: [1, 1, 1, 1, 1, 1, 1, 1] }], children: [text("")] },
      { id: "t", type: "table", children: [{ id: "r", type: "tr", children: Array.from({ length: 9 }, (_, i) => ({ id: `td${i}`, type: "td", children: [p(`tp${i}`, text("x"))] })) }] },
    ]
    expect(designIssues(content).map((issue) => [issue.code, issue.path?.[0]])).toEqual([
      ["design-all-caps", "caps"],
      ["design-bold-paragraph", "bold"],
      ["design-wall-of-text", "wall"],
      ["design-literal-markup", "html"],
      ["design-chart-overload", "pie"],
      ["design-table-wide", "t"],
    ])
  })

  it("flags stacked and overused callouts", () => {
    const callout = (id: string) => ({ id, type: "callout", variant: "info", children: [p(`${id}-p`, text("Note"))] })
    const content = [callout("c1"), callout("c2"), p("x", text("Body")), callout("c3"), p("y", text("Body")), callout("c4"), callout("c5")]
    expect(codes(designIssues(content))).toEqual(["design-callout-stack", "design-callout-stack", "design-callout-overuse"])
  })
})

describe("manual heading numbers", () => {
  it("flags '1 Introduction' as well as '1. Introduction' when numbering is on", () => {
    const content = [{ id: "h", type: "h1", children: [{ text: "1 Introduction" }] }, { id: "p", type: "p", children: [{ text: "Text." }] }]
    expect(designIssues(content, { headingNumbering: "1" }).map((item) => item.code)).toEqual(["design-manual-numbering"])
    expect(designIssues([{ id: "h", type: "h1", children: [{ text: "2026 roadmap" }] }, { id: "p", type: "p", children: [{ text: "x" }] }], { headingNumbering: "1" })).toEqual([])
  })
})

describe("headings in columns", () => {
  it("flags a level skip inside a column, which numbers as 3.0.1", () => {
    const content = [
      { id: "h", type: "h1", children: [{ text: "Results" }] },
      { id: "cols", type: "column_group", children: [{ id: "c1", type: "column", children: [{ id: "d", type: "h3", children: [{ text: "Dense" }] }, { id: "p", type: "p", children: [{ text: "x" }] }] }] },
    ]
    expect(designIssues(content).map((item) => item.code)).toContain("design-heading-skip")
  })
})

describe("bibliography citation style", () => {
  it("keeps a bibliography's citation style: it is not hand styling", () => {
    const before = { content: [], title: "T", publishing: {}, variables: [] }
    const after = { ...before, content: [{ id: "bib", type: "bibliography", style: "ieee", entries: [], children: [{ text: "" }] }] }
    const result = enforceAgentDesignPolicy(before as never, after as never)
    expect(result.diagnostics).toEqual([])
    expect((result.state.content[0] as { style?: string }).style).toBe("ieee")
  })
})
