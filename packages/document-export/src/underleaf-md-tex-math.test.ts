import { describe, expect, it } from "vitest"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"

type Node = { type?: string; texExpression?: string; text?: string; children?: Node[] }

function inlineMath(node: Node): string[] {
  const found: string[] = []
  const visit = (current: Node) => {
    if (current.type === "inline_equation") found.push(current.texExpression ?? "")
    current.children?.forEach(visit)
  }
  visit(node)
  return found
}

function text(node: Node): string {
  return node.text ?? (node.children ?? []).map(text).join("")
}

describe("LaTeX math delimiters", () => {
  it("reads \\(…\\) as inline math", () => {
    const [paragraph] = codec.parse("A full turn is \\(360^\\circ=2\\pi\\) radians, and \\( x \\) too.").content as Node[]
    expect(inlineMath(paragraph!)).toEqual(["360^\\circ=2\\pi", "x"])
  })

  it("reads \\[ … \\] on lines of their own as display math", () => {
    const content = codec.parse("Convert:\n\\[\n\\text{rad}=\\frac{\\pi}{180}\n\\]\nDone.").content as Node[]
    const equation = content.find((node) => node.type === "equation")
    expect(equation?.texExpression).toBe("\\text{rad}=\\frac{\\pi}{180}")
  })

  it("reads a one-line \\[ … \\] as display math", () => {
    const content = codec.parse("\\[ a^2+b^2=c^2 \\]").content as Node[]
    expect(content[0]).toMatchObject({ type: "equation", texExpression: "a^2+b^2=c^2" })
  })

  it("reads \\(…\\) inside table cells", () => {
    const [table] = codec.parse("| Angle | \\(\\sin\\theta\\) |\n| --- | --- |\n| 30° | \\(1/2\\) |").content as Node[]
    expect(inlineMath(table!)).toEqual(["\\sin\\theta", "1/2"])
  })

  it("leaves code, escapes and unclosed or empty delimiters alone", () => {
    const [paragraph] = codec.parse("Code `\\(x\\)`, an escaped \\\\(y\\\\), an empty \\(\\) and \\($5\\).").content as Node[]
    expect(inlineMath(paragraph!)).toEqual([])
    expect(text(paragraph!)).toContain("\\(x\\)")
  })

  it("keeps an id on a line that also has \\(…\\) math", () => {
    const [paragraph] = codec.parse("Where \\(k\\in\\mathbb Z\\). {#p1}").content as (Node & { id?: string })[]
    expect(paragraph).toMatchObject({ id: "p1" })
    expect(inlineMath(paragraph!)).toEqual(["k\\in\\mathbb Z"])
  })

  it("round-trips literal brackets and backslashed parentheses as text", () => {
    const content = [
      { id: "b1", type: "p", children: [{ text: "see [1] and [x] then \\(not math\\) or \\[no\\]" }] },
    ]
    const blocks = codec.serializeBlocks(content as never)
    expect(blocks.filter((block) => block.fenced)).toHaveLength(0)
    expect(codec.parse(codec.serialize(content as never)).content).toMatchObject(content)
  })

  it("does not take a one-line \\[ … \\] holding dollars as math", () => {
    const content = codec.parse("\\[$x$\\]").content as Node[]
    expect(content[0]?.type).not.toBe("equation")
  })
})

describe("LaTeX brackets inside a display block closed with an id", () => {
  it("are left to the block, which keeps its expression", () => {
    const content = codec.parse("$$\n\\int_0^1 x\\,dx\n$$ {#eq-y}\n\nAnd\n\n$$\n\\[\nx = 1\n\\]\n$$\n").content as Node[]
    expect(content.filter((node) => node.type === "equation")).toHaveLength(2)
    expect(content.some((node) => node.type === "p" && JSON.stringify(node).includes("x = 1"))).toBe(false)
  })
})
