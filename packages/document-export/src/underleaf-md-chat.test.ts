import { describe, expect, it } from "vitest"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"
import { normalizeChatMarkdown } from "./underleaf-md-chat"

type Node = Record<string, unknown>
const parse = (markdown: string) => codec.parse(markdown, { chatExport: true, knownBareCitationsOnly: true })
const json = (value: unknown) => JSON.stringify(value)

describe("normalizeChatMarkdown", () => {
  it("turns \\( \\) into inline math and \\[ \\] on their own lines into display math", () => {
    expect(normalizeChatMarkdown("cost \\( O(n) \\) here")).toBe("cost $O(n)$ here")
    expect(normalizeChatMarkdown("before\n\n\\[\n x = 1\n\\]\n\nafter")).toBe("before\n\n$$\nx = 1\n$$\n\nafter")
    expect(normalizeChatMarkdown("\\[ a + b \\]")).toBe("$$\na + b\n$$")
  })

  it("reads a \\[ \\] in the middle of a sentence as inline math", () => {
    expect(normalizeChatMarkdown("where \\[x\\] is small")).toBe("where $x$ is small")
  })

  it("drops HTML comments", () => {
    expect(normalizeChatMarkdown("a <!-- note\nspans lines --> b")).toBe("a  b")
  })

  it("leaves code spans, code fences and existing math alone", () => {
    const source = "`\\(x\\)` and\n\n```\n\\[ y \\]\n<!-- keep -->\n```\n\n$$\n\\(z\\)\n$$\n"
    expect(normalizeChatMarkdown(source)).toBe(source)
  })

  it("skips delimiters it cannot place safely", () => {
    for (const source of ["\\[ \\]", "\\( \\)", "\\(a $ b\\)", "\\[a $$ b\\]", "text \\[\nmulti\nline\n\\] text"]) {
      expect(normalizeChatMarkdown(source)).toBe(source)
    }
  })

  it("returns text without any trigger unchanged", () => {
    expect(normalizeChatMarkdown("plain **text**")).toBe("plain **text**")
  })
})

describe("chatExport parsing", () => {
  it("imports all four math delimiters as equations and keeps prices as text", () => {
    const { content } = parse("Inline $a$ and \\(b\\). A price of $5 and $10.\n\n$$\nc\n$$\n\n\\[\nd\n\\]\n")
    const text = json(content)
    expect(text).toContain('"texExpression":"a"')
    expect(text).toContain('"texExpression":"b"')
    expect(text).toContain("A price of $5 and $10.")
    const blocks = content as unknown as Node[]
    expect(blocks.filter((block) => block.type === "equation").map((block) => block.texExpression)).toEqual(["c", "d"])
  })

  it("reads \\( \\) as math without chatExport too, since agents write it, but keeps HTML comments", () => {
    const { content } = codec.parse("a \\(b\\) c <!-- note -->")
    expect(json(content)).toContain('"texExpression":"b"')
    expect(json(content)).toContain("note")
  })

  it("keeps an @mention as text instead of inventing a citation", () => {
    expect(json(parse("Ask @claude about it.").content)).not.toContain('"type":"cite"')
  })

  it("preserves tables with alignment, math in cells, nested lists and footnotes", () => {
    const markdown = [
      "| A | B |", "|:--|--:|", "| x | \\(y\\) |", "",
      "1. one", "   1. nested", "      - deep", "2. two", "",
      "Note.[^1]", "", "[^1]: The note.", "",
    ].join("\n")
    const { content } = parse(markdown)
    const text = json(content)
    expect(text).toContain('"type":"table"')
    expect(text).toContain('"align":"right"')
    expect(text).toContain('"texExpression":"y"')
    expect(text).toContain('"indent":3')
    expect(text).toContain('"type":"footnoteDefinition"')
  })

  it("reads front matter and hides HTML comments", () => {
    const parsed = parse("---\ntitle: Draft\n---\n\n<!-- hidden -->\n\n# Heading\n")
    expect(parsed.frontMatter).toMatchObject({ title: "Draft" })
    expect(json(parsed.content)).not.toContain("hidden")
  })
})
