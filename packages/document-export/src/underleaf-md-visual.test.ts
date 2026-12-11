import { describe, expect, it } from "vitest"
import { compileDrawingShapes } from "@underleaf/document-core/drawing-shapes"
import { canonicalBlock } from "./underleaf-md-compare"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"

type Node = Record<string, unknown>
const shapes = [
  { kind: "rect", id: "a", at: [10, 10], size: [20, 10], label: "Client" },
  { kind: "arrow", from: [30, 15], to: [60, 15], dashed: true },
]

function roundTrip(content: Node[]): string {
  const blocks = codec.serializeBlocks(content)
  expect(blocks.filter((block) => block.fenced)).toHaveLength(0)
  const markdown = codec.serialize(content)
  const back = codec.parse(markdown).content as unknown as Node[]
  content.forEach((node, index) => expect(canonicalBlock(back[index])).toBe(canonicalBlock(node)))
  return markdown
}

describe("chart, drawing and mermaid fences", () => {
  it("round trips a plot through its fence and accepts string shorthand", () => {
    const plot = { id: "figp", type: "plot", functions: [{ expression: "sin(x)" }, { expression: "x^2", label: "Square" }], xMin: -3, xMax: 3, caption: "Curves", children: [{ text: "" }] }
    expect(roundTrip([plot])).toContain("```plot {#figp}")
    const parsed = codec.parse('```plot {#fq}\n{"functions": ["2x + 1"], "yMin": 0}\n```')
    expect(parsed.content[0]).toMatchObject({ id: "fq", type: "plot", functions: [{ expression: "2x + 1" }], yMin: 0 })
    const bad = codec.parse('```plot\n{"functions": ["sin("]}\n```')
    expect(bad.content[0]).toMatchObject({ type: "code_block" })
  })


  it("parses a chart fence into a barchart node", () => {
    const parsed = codec.parse('```chart {#figrev}\n{"chartType": "pie", "labels": ["A", "B"], "datasets": [{"data": [3, 1]}], "caption": "Share"}\n```')
    expect(parsed.content[0]).toMatchObject({ id: "figrev", type: "barchart", chartType: "pie", labels: ["A", "B"], children: [{ text: "" }] })
  })

  it("parses a drawing fence and compiles its strokes", () => {
    const parsed = codec.parse(`\`\`\`drawing {#figd}\n${JSON.stringify(shapes)}\n\`\`\``)
    const node = parsed.content[0] as unknown as Node
    expect(node).toMatchObject({ id: "figd", type: "drawing", shapes })
    expect(node.strokes).toEqual(compileDrawingShapes(shapes as never))
  })

  it("parses a mermaid fence with attributes", () => {
    const parsed = codec.parse('```mermaid {#figm} caption="Flow" width="60%"\ngraph TD\n  A --> B\n```')
    expect(parsed.content[0]).toMatchObject({ id: "figm", type: "mermaid", source: "graph TD\n  A --> B", caption: "Flow", width: "60%" })
  })

  it("round trips all three through compact Markdown without stroke points", () => {
    const drawing = { id: "figd", type: "drawing", shapes, strokes: compileDrawingShapes(shapes as never), caption: "Overview", width: "70%", children: [{ text: "" }] }
    const chart = { id: "figc", type: "barchart", chartType: "line", labels: ["Q1", "Q2"], datasets: [{ label: "x", data: [1, 2] }], title: "T", children: [{ text: "" }] }
    const mermaid = { id: "figm", type: "mermaid", source: "graph TD\n  A --> B", caption: "Flow", children: [{ text: "" }] }
    const markdown = roundTrip([drawing, chart, mermaid])
    expect(markdown).toContain("```drawing {#figd}")
    expect(markdown).toContain("```chart {#figc}")
    expect(markdown).toContain('```mermaid {#figm} caption="Flow"')
    expect(markdown).not.toContain("points")
  })

  it("keeps a drawing with hand-drawn ink as an exact underleaf fence", () => {
    const ink = { id: 3, pen: "pen", color: "#000", size: 6, opacity: 1, points: [[1, 2, 0.5]] }
    const drawing = { id: "figd", type: "drawing", shapes, strokes: [...compileDrawingShapes(shapes as never), ink], children: [{ text: "" }] }
    expect(codec.serializeBlocks([drawing])[0]!.fenced).toBe(true)
  })

  it("rejects malformed fences as code blocks with a diagnostic", () => {
    for (const markdown of ['```chart\n{"labels": "nope"}\n```', "```chart\nnot json\n```", '```drawing\n[{"kind": "rect"}]\n```', '```chart\n{"type": "mermaid", "labels": [], "datasets": []}\n```']) {
      const parsed = codec.parse(markdown)
      expect(parsed.content[0]).toMatchObject({ type: "code_block" })
      expect(parsed.diagnostics.some((diagnostic) => diagnostic.code === "markdown-fence-invalid")).toBe(true)
    }
  })

  it("accepts the node-shaped JSON agents copy from node_schema", () => {
    const parsed = codec.parse('See @figc and @figd.\n\n```chart\n{"id": "figc", "type": "barchart", "labels": ["A"], "datasets": [{"data": [1]}]}\n```\n\n```drawing {#figd}\n{"shapes": [{"kind": "rect", "at": [1, 1], "size": [10, 10]}], "strokes": [], "caption": "D"}\n```')
    expect(parsed.diagnostics).toEqual([])
    expect(parsed.content[1]).toMatchObject({ id: "figc", type: "barchart", labels: ["A"] })
    expect(parsed.content[2]).toMatchObject({ id: "figd", type: "drawing", caption: "D" })
    expect(JSON.stringify(parsed.content[0]).match(/"type":"ref"/g)).toHaveLength(2)
  })

  it("resolves @refs to a fence declared in the same Markdown", () => {
    const parsed = codec.parse('See @figc.\n\n```chart {#figc}\n{"labels": ["A"], "datasets": [{"data": [1]}]}\n```')
    const paragraph = parsed.content[0] as unknown as Node
    expect(JSON.stringify(paragraph)).toContain('"type":"ref"')
  })
})
