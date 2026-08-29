import { describe, expect, it } from "vitest"
import { goldenDocumentValue } from "../golden-document"
import { plateToTypst } from "./serialize-document"
import { renderNode } from "./serialize-node"
import { applyVariables, convertLatexMathSafely, serializeInline } from "./serialize-text"

const ctx = { options: {}, variables: [] }

describe("plateToTypst", () => {
  it("leaves headings unnumbered by default", () => {
    const { source } = plateToTypst([
      { id: "h1", type: "h1", children: [{ text: "Introduction" }] },
    ] as any)
    expect(source).toContain("#set heading(numbering: none)")
  })

  it("supports explicit heading numbering", () => {
    const { source } = plateToTypst([
      { id: "h1", type: "h1", children: [{ text: "Introduction" }] },
    ] as any, { publishing: { headingNumbering: "1.1" } })
    expect(source).toContain('#set heading(numbering: "1.1")')
  })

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

  it("covers page setup fallbacks, headers, numbering, and accent settings", () => {
    for (const paperSize of ["a4", "us-letter", "legal", "a3", "a5", "b5", "unknown"] as const) {
      const { source } = plateToTypst([], {
        title: "Header #1",
        publishing: {
          paperSize,
          margin: paperSize === "a3" ? "compact" : paperSize === "a5" ? "wide" : "normal",
          header: true,
          pageNumbers: false,
          footer: false,
          fontSize: -1,
          lineSpacing: 0,
          accentColor: "#abc",
        },
      })
      expect(source).toContain("header: align(left)")
      expect(source).toContain("footer: none")
      expect(source).toContain("numbering: none")
      expect(source).toContain('rgb("#abc")')
    }
    const { source } = plateToTypst([], { publishing: { pageNumbers: true, footer: true, pageNumberStart: 3, pageNumberOffset: 2, accentColor: "#000000", fontSize: 12, lineSpacing: 1.2 } })
    expect(source).toContain("size: 12pt")
    expect(source).toContain("leading: 1.2em")
    expect(source).toContain('rgb("#1d4ed8")')
    expect(source).toContain("p >= 3")
    expect(source).toContain("+ 2")

    const malformed = plateToTypst([null, "not-an-element", { type: "p", children: [{ text: "No id" }] }] as any)
    expect(malformed.source).toContain("No id")
    expect(malformed.sourceMap.some((entry) => entry.blockId === "block-2")).toBe(true)
  })

  it("covers alignment, aliases, and unknown nodes", () => {
    expect(renderNode({ type: "p", align: "justify", children: [{ text: "Justified" }] } as any, ctx)).toContain("justify: true")
    expect(renderNode({ type: "p", align: "center", children: [{ text: "Centered" }] } as any, ctx)).toContain("#align(center)")
    expect(renderNode({ type: "p", align: "right", children: [{ text: "Right" }] } as any, ctx)).toContain("#align(right)")
    expect(renderNode({ type: "p", align: "unsupported", children: [{ text: "Plain" }] } as any, ctx)).toBe("Plain")
    expect(renderNode({ type: "paragraph", children: [{ text: "Alias" }] } as any, ctx)).toBe("Alias")
    expect(renderNode({ type: "unknown", children: [null, { text: "Fallback" }] } as any, ctx)).toContain("Fallback")
    expect(renderNode({ type: "unknown" } as any, ctx)).toBe("")
    expect(renderNode({ children: [{ text: "No explicit type" }] } as any, ctx)).toBe("No explicit type")
    expect(renderNode(null as any, ctx)).toBe("")
  })

  it("serializes every list branch and handles malformed children", () => {
    expect(renderNode({ type: "p", listStyleType: "bullet", indent: 0, children: [{ text: "Bullet" }] } as any, ctx)).toBe("- Bullet")
    expect(renderNode({ type: "p", listStyleType: "number", indent: 2, children: [{ text: "Number" }] } as any, ctx)).toBe("  + Number")
    expect(renderNode({ type: "p", listStyleType: "todo", checked: true, children: [{ text: "Done" }] } as any, ctx)).toBe("- [x] Done")
    expect(renderNode({ type: "p", listStyleType: "todo", checked: false, children: [{ text: "Open" }] } as any, ctx)).toBe("- [ ] Open")
    expect(renderNode({ type: "blockquote", children: [null, { type: "p", children: [{ text: "Quote" }] }] } as any, ctx)).toContain("Quote")
    expect(renderNode({ type: "p", children: undefined } as any, ctx)).toBe("")
  })

  it("uses a raw-code fence longer than any embedded backtick run", () => {
    const source = renderNode({ type: "code_block", lang: "bad language\n", children: [{ type: "code_line", children: [{ text: "````" }, { text: "" }] }] } as any, ctx)
    expect(source).toContain("`````badlanguage\n````\n`````")
    expect(source).not.toContain("bad language")
    expect(renderNode({ type: "code_block", children: [{ text: "raw line" }, { type: "ignored" }] } as any, ctx)).toContain("raw line")
  })

  it("escapes media paths and rejects unsafe widths", () => {
    const image = renderNode({ type: "img", url: `/tmp/\"quoted\\path.png`, width: "100%; #bad" } as any, ctx)
    expect(image).toContain('image("/tmp/\\\"quoted\\\\path.png", width: 100%)')
    const fallback = renderNode({ type: "img", id: "fallback", width: "300pt" } as any, ctx)
    expect(fallback).toContain('/images/fallback.png", width: 300pt')
    expect(renderNode({ type: "drawing", children: [{ text: "" }] } as any, ctx)).toBe("")
    expect(renderNode({ type: "mermaid", source: "   " } as any, ctx)).toBe("")
    expect(renderNode({ type: "mermaid", source: "flowchart LR\nA-->B" } as any, ctx)).toContain("// flowchart LR")
    expect(renderNode({ type: "mermaid", source: 42 } as any, ctx)).toBe("")
    expect(renderNode({ type: "img" } as any, ctx)).toBe("")
    expect(renderNode({ type: "img", _imageId: "image-1", _ext: "jpg", caption: "Figure #1" } as any, ctx)).toContain("caption: [Figure \\#1]")
  })

  it("serializes spans, captions, charts, and safe math fallbacks", () => {
    const table = renderNode({
      type: "table",
      children: [{ type: "table_row", children: [
        { type: "table_header_cell", colSpan: 2, children: [{ type: "p", children: [{ text: "H" }] }] },
        { type: "td", rowSpan: 2, children: [{ type: "p", children: [{ text: "D" }] }] },
      ] }],
    } as any, ctx)
    expect(table).toContain("colspan: 2")
    expect(table).toContain("rowspan: 2")
    expect(renderNode({ type: "table", children: [{ type: "bad" }] } as any, ctx)).toBe("")
    expect(renderNode({ type: "table" } as any, ctx)).toBe("")
    expect(renderNode({ type: "table", children: [{ type: "table_row", children: [{ type: "td", children: [{ type: "unknown" }] }] }] } as any, ctx)).toContain("[]")
    expect(renderNode({ type: "chart", labels: [], datasets: [] } as any, ctx)).toBe("")
    expect(renderNode({ type: "chart", labels: "bad", datasets: "bad" } as any, ctx)).toBe("")
    expect(renderNode({ type: "chart", title: "Chart", labels: ["A"], datasets: [{ label: "S", data: [1] }] } as any, ctx)).toContain("Chart")
    expect(renderNode({ type: "chart", labels: ["A", "B"], datasets: [{ label: "S1", data: [1, 2] }, { label: "S2", data: [2, 1] }, {}, { data: ["not-number", 0] }] } as any, ctx)).toContain("S2")
    expect(renderNode({ type: "equation", texExpression: "x +" } as any, ctx)).toContain("x +")
    expect(renderNode({ type: "equation", texExpression: "\\frac{a}{b}", caption: "Eq" } as any, ctx)).toContain("supplement: [Equation]")
    expect(renderNode({ type: "equation", texExpression: 42 } as any, ctx)).toBe("")
  })

  it("serializes all inline node fallbacks without throwing", () => {
    expect(serializeInline(undefined as any, ctx)).toBe("")
    expect(serializeInline([null, undefined, { text: "plain", bold: true, italic: true, underline: true, strikethrough: true, highlight: true }], ctx)).toContain("#highlight[")
    expect(serializeInline([{ type: "a", url: `https://x/\\\"q`, children: undefined }], ctx)).toContain("https://x/")
    expect(serializeInline([{ type: "date", rawDate: "2026" }], ctx)).toBe("2026")
    expect(serializeInline([{ type: "date", date: "2027" }], ctx)).toBe("2027")
    expect(serializeInline([{ type: "date", children: [{ text: "fallback" }] }], ctx)).toBe("fallback")
    expect(serializeInline([{ type: "date" }], ctx)).toBe("")
    expect(serializeInline([{ type: "date", date: 42, rawDate: 43 } as any], ctx)).toBe("")
    expect(serializeInline([{ type: "footnote", children: [{ text: "note" }] }], ctx)).toContain("note")
    expect(serializeInline([{ type: "footnote" }], ctx)).toContain("#footnote[]")
    expect(serializeInline([{ type: "footnote_reference", identifier: "1" }], ctx)).toContain("[1]")
    expect(serializeInline([{ type: "unknown", children: [{ text: "nested" }] }], ctx)).toBe("nested")
    expect(serializeInline([{ text: "`` inside", code: true }], ctx)).toContain("``` inside```")
  })

  it("covers academic and layout node renderers", () => {
    expect(renderNode({ type: "toggle", children: [{ type: "p", children: [{ text: "Hidden" }] }] } as any, ctx)).toContain("▶")
    expect(renderNode({ type: "column_group", children: [{ type: "column", children: [{ text: "A" }] }, { type: "column", children: [{ text: "B" }] }] } as any, ctx)).toContain("columns: (1fr, 1fr)")
    expect(renderNode({ type: "column_group", children: [] } as any, ctx)).toBe("")
    expect(renderNode({ type: "problem", number: "2", children: [{ type: "problem_question", children: [{ text: "Q" }] }, { type: "problem_solution", children: [{ text: "A" }] }] } as any, ctx)).toContain("Problem 2")
    expect(renderNode({ type: "problem", children: [] } as any, ctx)).toContain("Problem]")
    expect(renderNode({ type: "definition", title: "Term", children: [{ type: "definition_content", children: [{ text: "Meaning" }] }] } as any, ctx)).toContain("Meaning")
    expect(renderNode({ type: "definition", children: [] } as any, ctx)).toContain("Definition]")
    expect(renderNode({ type: "toc", title: "Contents" } as any, ctx)).toContain("Contents")
    expect(renderNode({ type: "callout", children: [] } as any, ctx)).toContain("💡")
    expect(renderNode({ type: "toc" } as any, ctx)).toContain("Table of Contents")
    expect(renderNode({ type: "pagebreak" } as any, ctx)).toBe("#pagebreak()")
    expect(renderNode({ type: "page_break" } as any, ctx)).toBe("#pagebreak()")
    expect(renderNode({ type: "p", fontFamily: "lora", children: [{ text: "Scoped" }] } as any, ctx)).toContain("#set text(font:")
    expect(renderNode({ type: "definition_title", children: [{ text: "Title" }] } as any, ctx)).toBe("Title")
    expect(renderNode({ type: "column", children: [{ text: "Column" }] } as any, ctx)).toBe("Column")
    expect(renderNode({ type: "column_group" } as any, ctx)).toBe("")
  })

  it("covers variable and safe-math fallbacks", () => {
    expect(applyVariables("plain", [])).toBe("plain")
    expect(applyVariables("Hello {{name}} {{missing}}", [{ key: "name", value: "Ada" }])).toBe("Hello Ada {{missing}}")
    expect(serializeInline([{ text: 42 } as any], ctx)).toBe("")
    expect(serializeInline([{ type: "a", children: [{ text: "label" }] }], ctx)).toContain('#link("")[label]')
    expect(serializeInline([{ type: "inline_equation", texExpression: 42 } as any], ctx)).toBe("")
    expect(convertLatexMathSafely("x +")).toBe("")
    expect(convertLatexMathSafely("\\frac{x}{y}")).toContain("frac")
    expect(convertLatexMathSafely("\\text{unterminated")).toBe("")
    expect(convertLatexMathSafely("x)")).toBe("")
    expect(convertLatexMathSafely("(")).toBe("")
  })
})
