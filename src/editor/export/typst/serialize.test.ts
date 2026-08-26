import { describe, expect, it } from "vitest"
import { goldenDocumentValue } from "../golden-document"
import { plateToTypst } from "./serialize-document"

describe("plateToTypst", () => {
  it("serializes page setup, headings, text marks and links", () => {
    const { source, sourceMap } = plateToTypst(goldenDocumentValue, {
      title: "Golden Doc",
      publishing: {
        paperSize: "a4",
        margin: "normal",
        fontFamily: "lm-roman",
      },
    })

    expect(source).toContain("#set page(")
    expect(source).toContain('paper: "a4"')
    expect(source).toContain("#set text(")
    expect(source).toContain("#set par(leading: 0.65em)")
    expect(source).not.toContain("#set leading(")
    expect(source).toContain("= Golden document")
    expect(source).toContain("== Lists")
    expect(source).toContain("#strong[bold]")
    expect(source).toContain("#emph[italic]")
    expect(source).toContain("#underline[underline]")
    expect(source).toContain("#strike[strikethrough]")
    expect(source).toContain("#highlight[highlight]")
    expect(source).toContain("`inline-code`")
    expect(source).toContain('#link("https://underleaf.dev")[link]')
    expect(sourceMap.length).toBeGreaterThan(0)
    expect(sourceMap.some((entry) => entry.blockId === "golden-h1")).toBe(true)
  })

  it("serializes lists and todos with indent structure", () => {
    const { source } = plateToTypst(goldenDocumentValue)
    expect(source).toContain("- Bullet one")
    expect(source).toContain("  - Nested bullet")
    expect(source).toContain("+ Numbered step")
    expect(source).toContain("- [x] Shipped task")
    expect(source).toContain("- [ ] Open task")
  })

  it("serializes quotes, code blocks, tables and math", () => {
    const { source } = plateToTypst(goldenDocumentValue)
    expect(source).toContain("#block(")
    expect(source).toContain("A quoted line.")
    expect(source).toContain("```ts")
    expect(source).toContain("const doc = editor.children")
    expect(source).toContain("#table(")
    expect(source).toContain("[*Format*]")
    expect(source).toContain("[*Round trip*]")
    expect(source).toContain("$ E = m c^2 $")
    expect(source).toContain("$a^2 + b^2 = c^2$")
  })

  it("resolves template variables in text and title", () => {
    const value = [
      {
        id: "p-var",
        type: "p",
        children: [{ text: "Hello, {{userName}}!" }],
      },
    ]
    const { source } = plateToTypst(value as any, {
      title: "Doc for {{userName}}",
      variables: [{ key: "userName", value: "Alice" }],
    })
    expect(source).toContain("Hello, Alice!")
  })

  it("serializes cover page when enabled in publishing", () => {
    const { source, sourceMap } = plateToTypst(goldenDocumentValue, {
      title: "Cover Title",
      publishing: {
        coverPage: {
          enabled: true,
          title: "Cover Title",
          author: "Jane Doe",
          subject: "Physics",
          variant: "centered",
        },
      },
    })
    expect(source).toContain("Jane Doe")
    expect(sourceMap.some((e) => e.blockId === "__cover__")).toBe(true)
  })
})
