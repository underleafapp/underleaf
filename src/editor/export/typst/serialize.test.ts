import { describe, expect, it } from "vitest"
import { plateToTypst } from "./serialize-document"
import { renderNode, typstNodeRenderers } from "./serialize-node"
import { applyVariables, convertLatexMathSafely, serializeInline } from "./serialize-text"
import { CALLOUT_VARIANTS, TYPST_BLOCK_TYPES, normalizeCalloutVariant } from "./contract"
import { normalizeChartData, chartColor } from "@/lib/chart-model"
import { normalizeColor } from "@underleaf/document-export/typst/escape"

const ctx = { options: {}, variables: [], diagnostics: [], footnotes: new Map<string, string>(), assets: new Map() }

const testDocumentValue = [
  { id: "test-h1", type: "h1", children: [{ text: "Golden document" }] },
  {
    id: "test-marks",
    type: "p",
    children: [
      { text: "Plain " },
      { text: "bold", bold: true },
      { text: ", " },
      { text: "italic", italic: true },
      { text: ", " },
      { text: "underline", underline: true },
      { text: ", " },
      { text: "strikethrough", strikethrough: true },
      { text: ", " },
      { text: "highlight", highlight: true },
      { text: ", " },
      { text: "inline-code", code: true },
      { text: ", plus a " },
      { type: "a", url: "https://underleaf.dev", target: "_blank", children: [{ text: "link" }] },
    ],
  },
  { id: "test-h2", type: "h2", children: [{ text: "Lists" }] },
  { id: "test-ul", type: "p", indent: 1, listStyleType: "disc", children: [{ text: "Bullet one" }] },
  { id: "test-todo-1", type: "p", indent: 1, listStyleType: "todo", checked: true, children: [{ text: "Shipped task" }] },
  { id: "test-todo-2", type: "p", indent: 1, listStyleType: "todo", checked: false, children: [{ text: "Open task" }] },
  { id: "test-ol", type: "p", indent: 1, listStyleType: "decimal", children: [{ text: "Numbered step" }] },
  { id: "test-quote", type: "blockquote", children: [{ type: "p", children: [{ text: "A quoted line." }] }] },
  { id: "test-code", type: "code_block", lang: "ts", children: [{ type: "code_line", children: [{ text: "const doc = editor.children" }] }, { type: "code_line", children: [{ text: "save(doc)" }] }] },
  {
    id: "test-table",
    type: "table",
    children: [{
      id: "test-row",
      type: "tr",
      children: [
        { id: "test-th-1", type: "th", children: [{ type: "p", children: [{ text: "Format" }] }] },
        { id: "test-th-2", type: "th", children: [{ type: "p", children: [{ text: "Round trip" }] }] },
      ],
    }],
  },
  { id: "test-equation", type: "equation", texExpression: "E = mc^2", children: [{ text: "" }] },
  { id: "test-inline-equation", type: "p", children: [{ text: "Inline math " }, { type: "inline_equation", texExpression: "a^2 + b^2 = c^2", children: [{ text: "" }] }] },
] as any

describe("plateToTypst", () => {
  it("resolves built-in variables in body text as well as titles", () => {
    const { source } = plateToTypst([
      { id: "p", type: "p", children: [{ text: "Year {{currentYear}}" }] },
    ] as any, { title: "{{currentYear}}" })
    const year = String(new Date().getFullYear())
    expect(source).toContain(`Year ${year}`)
    expect(source).toContain(`header: none`)
  })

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
    expect(source).toContain('#set heading(numbering: (..nums) =>')
    expect(source).toContain('numbering("1.1", ..n)')
  })

  it("serializes page setup, headings, text marks and links", () => {
    const { source, sourceMap } = plateToTypst(testDocumentValue, {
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
    expect(sourceMap.some((entry) => entry.blockId === "test-h1")).toBe(true)
  })

  it("serializes lists and todos with indent structure", () => {
    const { source } = plateToTypst(testDocumentValue)
    expect(source).toContain("#list(")
    expect(source).toContain("marker: [•]")
    expect(source).toContain("☑ #text(fill: luma(120))[#strike[Shipped task]]")
    expect(source).toContain("☐ Open task")
    expect(source).toContain("#enum(")
  })

  it("serializes quotes, code blocks, tables and math", () => {
    const { source } = plateToTypst(testDocumentValue)
    expect(source).toContain("#block(")
    expect(source).toContain("A quoted line.")
    expect(source).toContain("```ts")
    expect(source).toContain("const doc = editor.children")
    expect(source).toContain("#table(")
    expect(source).toContain("#strong[Format]")
    expect(source).toContain("#strong[Round trip]")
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
    const { source, sourceMap } = plateToTypst(testDocumentValue, {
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

  it("ignores malformed cover fields instead of crashing export", () => {
    const { source } = plateToTypst(testDocumentValue, {
      publishing: {
        coverPage: {
          enabled: true,
          title: "Robust cover",
          lines: [null, { label: "Incomplete" }, { label: "Advisor", value: "Jane Doe" }],
        },
      },
    } as any)
    expect(source).toContain("Robust cover")
    expect(source).toContain("Advisor")
    expect(source).toContain("Jane Doe")
    expect(source).not.toContain("Incomplete")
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

  it("covers alignment and rejects legacy aliases at the renderer boundary", () => {
    expect(renderNode({ type: "p", align: "justify", children: [{ text: "Justified" }] } as any, ctx)).toContain("justify: true")
    expect(renderNode({ type: "p", align: "center", children: [{ text: "Centered" }] } as any, ctx)).toContain("#align(center)")
    expect(renderNode({ type: "p", align: "right", children: [{ text: "Right" }] } as any, ctx)).toContain("#align(right)")
    expect(renderNode({ type: "p", align: "unsupported", children: [{ text: "Plain" }] } as any, ctx)).toBe("Plain")
    expect(renderNode({ type: "paragraph", children: [{ text: "Alias" }] } as any, ctx)).toContain("Unsupported paragraph block")
    expect(renderNode({ type: "unknown", children: [null, { text: "Fallback" }] } as any, ctx)).toContain("Fallback")
    expect(renderNode({ type: "unknown" } as any, ctx)).toContain("Unsupported unknown block")
    expect(renderNode({ children: [{ text: "No explicit type" }] } as any, ctx)).toContain("Unsupported block")
    expect(renderNode(null as any, ctx)).toBe("")
  })

  it("serializes every list branch and handles malformed children", () => {
    expect(renderNode({ type: "p", listStyleType: "bullet", indent: 0, children: [{ text: "Bullet" }] } as any, ctx)).toContain("#list(")
    expect(renderNode({ type: "p", listStyleType: "number", indent: 2, children: [{ text: "Number" }] } as any, ctx)).toContain("#enum(")
    expect(renderNode({ type: "p", listStyleType: "todo", checked: true, children: [{ text: "Done" }] } as any, ctx)).toContain("☑ #text(fill: luma(120))[#strike[Done]]")
    expect(renderNode({ type: "p", listStyleType: "todo", checked: false, children: [{ text: "Open" }] } as any, ctx)).toContain("☐ Open")
    expect(renderNode({ type: "blockquote", children: [null, { type: "p", children: [{ text: "Quote" }] }] } as any, ctx)).toContain("Quote")
    expect(renderNode({ type: "p", children: undefined } as any, ctx)).toBe("")
  })

  it("nests list items and preserves aliases, starts, and restarts", () => {
    const result = plateToTypst([
      { id: "list-1", type: "p", indent: 1, listStyleType: "decimal", listStart: 3, children: [{ text: "First" }] },
      { id: "list-2", type: "li", indent: 2, listStyleType: "lower-alpha", children: [{ text: "Nested" }] },
      { id: "list-3", type: "p", indent: 1, listStyleType: "decimal", children: [{ text: "Second" }] },
      { id: "list-4", type: "p", indent: 1, listStyleType: "decimal", listRestart: true, listStart: 1, children: [{ text: "Restarted" }] },
    ] as any)
    expect(result.source).toContain('#enum(')
    expect(result.source).toContain('numbering: "a."')
    expect(result.source).toContain('start: 3')
    expect(result.source).toContain('start: 1')
    expect(result.sourceMap.map((entry) => entry.blockId)).toEqual(expect.arrayContaining(["list-1", "list-2", "list-3", "list-4"]))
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
    const fallback = renderNode({ type: "img", id: "fallback", width: "300pt" } as any, {
      ...ctx,
      assets: new Map([["fallback", { id: "fallback", ext: "png" }]]),
    })
    expect(fallback).toContain('/images/fallback.png", width: 300pt')
    expect(renderNode({ type: "drawing", children: [{ text: "" }] } as any, ctx)).toContain("Drawing unavailable")
    expect(renderNode({ type: "mermaid", source: "   " } as any, ctx)).toContain("Mermaid unavailable")
    expect(renderNode({ type: "mermaid", source: "flowchart LR\nA-->B" } as any, ctx)).toContain("flowchart LR")
    expect(renderNode({ type: "mermaid", source: 42 } as any, ctx)).toContain("Mermaid unavailable")
    expect(renderNode({ type: "img" } as any, ctx)).toContain("Image unavailable")
    expect(renderNode({ type: "img", id: "image-1", caption: "Figure #1" } as any, {
      ...ctx,
      assets: new Map([["image-1", { id: "image-1", ext: "jpg" }]]),
    })).toContain("caption: [Figure \\#1]")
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
    expect(renderNode({ type: "table", children: [{ type: "bad" }] } as any, ctx)).toContain("Empty table")
    expect(renderNode({ type: "table" } as any, ctx)).toContain("Empty table")
    expect(renderNode({ type: "table", children: [{ type: "table_row", children: [{ type: "td", children: [{ type: "unknown" }] }] }] } as any, ctx)).toContain("#table(")
    expect(renderNode({ type: "barchart", labels: [], datasets: [] } as any, ctx)).toContain("Empty chart")
    expect(renderNode({ type: "barchart", labels: "bad", datasets: "bad" } as any, ctx)).toContain("Empty chart")
    expect(renderNode({ type: "barchart", title: "Chart", labels: ["A"], datasets: [{ label: "S", data: [1] }] } as any, ctx)).toContain("Chart")
    expect(renderNode({ type: "barchart", labels: ["A", "B"], datasets: [{ label: "S1", data: [1, 2] }, { label: "S2", data: [2, 1] }, {}, { data: ["not-number", 0] }] } as any, ctx)).toContain("S2")
    expect(renderNode({ type: "equation", texExpression: "x +" } as any, ctx)).toContain("x +")
    // A captioned equation keeps its own number; the caption is set below it.
    expect(renderNode({ type: "equation", texExpression: "\\frac{a}{b}", caption: "Eq" } as any, ctx)).toContain("#align(center)[#text(size: 0.9em)[Eq]]")
    expect(renderNode({ type: "equation", texExpression: 42 } as any, ctx)).toContain("Empty equation")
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
    expect(serializeInline([{ type: "footnote" }], ctx)).toContain("#footnote[Missing footnote]")
    expect(serializeInline([{ type: "footnoteReference", identifier: "1" }], ctx)).toContain("[1]")
    expect(serializeInline([{ type: "footnoteReference", children: [{ text: "fallback" }] }], ctx)).toContain("Missing footnote")
    expect(ctx.diagnostics.some((diagnostic: any) => diagnostic.message.includes("without an identifier"))).toBe(true)
    expect(serializeInline([{ type: "unknown", children: [{ text: "nested" }] }], ctx)).toContain("Unsupported inline unknown")
    expect(serializeInline([{ type: "unknown" }], ctx)).toContain("Unsupported inline unknown")
    expect(serializeInline([{ type: "footnoteInput", children: [{ text: "edit-only" }] }], ctx)).toContain("Footnote input")
    expect(serializeInline([{ text: "`` inside", code: true }], ctx)).toBe("``` `` inside```")
    expect(serializeInline([{ text: "plain code", code: true }], ctx)).toBe("`plain code`")
    expect(serializeInline([{ text: "ends with `", code: true }], ctx)).toBe("``ends with ` ``")
  })

  it("converts pixel and relative text sizes and honors semantic font weight", () => {
    const { source } = plateToTypst([{
      id: "text-size-compatibility",
      type: "p",
      children: [
        { text: "Pixels", fontSize: "16px" },
        { text: " Relative", fontSize: "1.25em" },
        { text: " Bold", fontWeight: "bold" },
      ],
    }] as any)
    expect(source).toContain("#text(size: 12pt)[Pixels]")
    expect(source).toContain("#text(size: 1.25em)[ Relative]")
    expect(source).toContain("#strong[ Bold]")
  })

  it("covers canonical layout node renderers", () => {
    expect(renderNode({ type: "toggle", children: [{ type: "p", children: [{ text: "Hidden" }] }] } as any, ctx)).toContain("▾")
    expect(renderNode({ type: "column_group", children: [{ type: "column", width: "30%", children: [{ text: "A" }] }, { type: "column", width: "70%", children: [{ text: "B" }] }] } as any, ctx)).toContain("columns: (0.6000fr, 1.4000fr)")
    expect(renderNode({ type: "column_group", children: [] } as any, ctx)).toContain("Empty column group")
    expect(renderNode({ type: "callout", variant: "note", children: [{ type: "p", children: [{ text: "Problem 2", bold: true }] }, { type: "p", children: [{ text: "Meaning" }] }] } as any, ctx)).toContain("Problem 2")
    expect(renderNode({ type: "toc", title: "Contents" } as any, ctx)).toContain("Contents")
    expect(renderNode({ type: "callout", children: [] } as any, ctx)).toContain("💡")
    expect(renderNode({ type: "callout", icon: "warning", children: [] } as any, ctx)).toContain("⚠️")
    expect(renderNode({ type: "toc" } as any, ctx)).toContain("Table of Contents")
    expect(renderNode({ type: "pagebreak" } as any, ctx)).toBe("#pagebreak()")
    expect(renderNode({ type: "p", fontFamily: "lora", children: [{ text: "Scoped" }] } as any, ctx)).toContain("#set text(font:")
    expect(renderNode({ type: "column", children: [{ text: "Column" }] } as any, ctx)).toBe("Column")
    expect(renderNode({ type: "column_group" } as any, ctx)).toContain("Empty column group")
  })

  it("reports reference problems even on blocks without IDs", () => {
    const { diagnostics } = plateToTypst([{ type: "p", children: [{ type: "ref", target: "missing", children: [{ text: "" }] }] }] as any)
    expect(diagnostics).toEqual([expect.objectContaining({ severity: "error", phase: "validation" })])
    expect(diagnostics[0]).not.toHaveProperty("blockId")
  })

  it("covers variable and safe-math fallbacks", () => {
    expect(applyVariables("plain", [])).toBe("plain")
    expect(applyVariables("Hello {{name}} {{missing}}", [{ key: "name", value: "Ada" }])).toBe("Hello Ada {{missing}}")
    expect(serializeInline([{ text: 42 } as any], ctx)).toBe("")
    expect(serializeInline([{ type: "a", children: [{ text: "label" }] }], ctx)).toBe("label")
    expect(serializeInline([{ type: "inline_equation", texExpression: 42 } as any], ctx)).toBe("")
    expect(convertLatexMathSafely("x +")).toBe("")
    expect(convertLatexMathSafely("\\frac{x}{y}")).toContain("frac")
    expect(convertLatexMathSafely("\\boxed{A\\to BC}")).toBe("#box[A arrow.r B C]")
    expect(convertLatexMathSafely("\\text{unterminated")).toBe("")
    expect(convertLatexMathSafely("x)")).toBe("")
    expect(convertLatexMathSafely("(")).toBe("")
    expect(convertLatexMathSafely(String.raw`(\}`)).toBe("")
    // Unknown commands would abort the whole compile, so they never pass through.
    expect(convertLatexMathSafely(String.raw`\foobar{x}`)).toBe("")
    expect(convertLatexMathSafely(String.raw`\lVert x \rVert`)).not.toBe("")
    expect(convertLatexMathSafely(String.raw`\{x)`)).toBe("")
    expect(serializeInline([{ type: "inline_equation", texExpression: "x + y % comment" }], ctx)).toBe("$ x + y $")
    expect(serializeInline([{ text: "Superscript", superscript: true, fontFamily: "Source Serif 4" }], ctx)).toContain("#text(font:")
    expect(serializeInline([{ text: "Superscript", superscript: true }], ctx)).toContain("#super[")
    expect(serializeInline([{ children: [{ text: "fallback" }] }] as any, ctx)).toBe("fallback")
  })

  it("normalizes alpha-bearing CSS colors without discarding transparency", () => {
    expect(normalizeColor("rgba(100%, 0%, 0%, 50%)")).toBe("#ff000080")
  })

  it("uses deterministic source-map identities for adjacent list items without IDs", () => {
    const result = plateToTypst([
      { type: "p", indent: 1, listStyleType: "disc", children: [{ text: "First" }] },
      { type: "p", indent: 1, listStyleType: "disc", children: [{ text: "Second" }] },
      { id: "following", type: "p", children: [{ text: "After list" }] },
    ] as any)
    expect(result.sourceMap.some((entry) => entry.blockId === "block-0")).toBe(true)
    expect(result.sourceMap.some((entry) => entry.blockId === "block-1")).toBe(true)
  })

  it("keeps soft returns and leading list-like text literal in Typst markup", () => {
    const output = renderNode({
      type: "p",
      children: [{ text: "First line\n- second line\n+ third line\n= fourth line" }],
    } as any, ctx)

    expect(output).toBe("First line#linebreak()\\- second line#linebreak()\\+ third line#linebreak()\\= fourth line")
  })

  it("maps every callout variant and keeps literal editor text literal", () => {
    for (const [variant, palette] of Object.entries(CALLOUT_VARIANTS)) {
      const result = plateToTypst([{
        id: `callout-${variant}`,
        type: "callout",
        variant,
        children: [{ type: "p", children: [{ text: "Bold", bold: true }, { text: " **literal**" }] }],
      }] as any)
      expect(result.source).toContain(`rgb("${palette.accent}")`)
      expect(result.source).toContain("#strong[Bold]")
      expect(result.source).toContain("\\*\\*literal\\*\\*")
      // Callouts render cleanly; the only note is the academic-profile hint.
      expect(result.diagnostics).toEqual([expect.objectContaining({ code: "academic-avoid", severity: "info", blockId: `callout-${variant}` })])
    }
    const danger = plateToTypst([{ id: "danger", type: "callout", variant: "danger", children: [{ type: "p", children: [{ text: "Danger" }] }] }] as any)
    expect(danger.source).toContain(`rgb("${CALLOUT_VARIANTS.error.accent}")`)
    expect(normalizeCalloutVariant("danger")).toBe("error")
    expect(normalizeCalloutVariant("not-real")).toBe("note")
  })

  it("collects real footnote definitions and reports unresolved references", () => {
    const result = plateToTypst([
      { id: "ref", type: "p", children: [{ text: "Reference " }, { type: "footnoteReference", identifier: "a", children: [{ text: "a" }] }] },
      { id: "def", type: "footnoteDefinition", identifier: "a", children: [{ type: "p", children: [{ text: "Definition", italic: true }] }] },
      { id: "unresolved", type: "p", children: [{ type: "footnoteReference", identifier: "missing", children: [{ text: "missing" }] }] },
    ] as any)
    expect(result.source).toContain("#footnote[#emph[Definition]]")
    expect(result.source).not.toContain("footnoteDefinition")
    expect(result.diagnostics.some((diagnostic) => diagnostic.message.includes("missing"))).toBe(true)
    expect(result.sourceMap.some((entry) => entry.blockId === "def")).toBe(false)
  })

  it("reports duplicate canonical footnote definitions", () => {
    const result = plateToTypst([
      { id: "alias-ref", type: "p", children: [{ type: "footnoteReference", identifier: "alias" }] },
      { id: "alias-def", type: "footnoteDefinition", identifier: "alias", children: [{ type: "p", children: [{ text: "Alias definition" }] }] },
      { id: "duplicate-def", type: "footnoteDefinition", identifier: "alias", children: [{ type: "p", children: [{ text: "Ignored duplicate" }] }] },
    ] as any)
    expect(result.source).toContain("Alias definition")
    expect(result.source).not.toContain("Ignored duplicate")
    expect(result.diagnostics.some((diagnostic) => diagnostic.message.includes("Duplicate footnote definition alias"))).toBe(true)
  })

  it("serializes inline styles, captions, media fallbacks, and safe dimensions", () => {
    const result = plateToTypst([
      { id: "styled", type: "p", align: "end", children: [{ text: "styled", subscript: true, superscript: false, kbd: true, color: "#123456", backgroundColor: "#fedcba", fontSize: 12 }] },
      { id: "image", type: "img", width: 240, caption: [{ text: "Caption", underline: true }], children: [{ text: "" }] },
      { id: "video", type: "video", url: "https://example.com/video", caption: [{ text: "Video" }], children: [{ text: "" }] },
      { id: "pending", type: "placeholder", name: "pending.png", children: [{ text: "" }] },
    ] as any, { assets: new Map([["image", { id: "image", ext: "png" }]]) })
    expect(result.source).toContain("#sub[")
    expect(result.source).toContain("#box(")
    expect(result.source).toContain('width: 180pt')
    expect(result.source).toContain("#underline[Caption]")
    expect(result.source).toContain('#link("https://example.com/video")')
    expect(result.source).toContain("pending.png")
  })

  it("reports unsafe URLs, colors, sizes, widths, and malformed table styling", () => {
    const result = plateToTypst([
      { id: "unsafe", type: "p", indent: 2, lineHeight: 1.5, children: [
        { text: "unsafe", color: "rgb(999, 2, 3)", backgroundColor: "#xyz", fontSize: "calc(1em)", fontFamily: "not-a-bundled-font" },
        { type: "a", url: "javascript:alert(1)", children: [{ text: "bad link" }] },
      ] },
      { id: "unsafe-image", type: "img", url: "javascript:alert(1)", children: [{ text: "" }] },
      { id: "bad-image", type: "img", url: "https://example.com/image.png", width: "calc(100% - 2px)", children: [{ text: "" }] },
      { id: "bad-table", type: "table", children: [{ type: "tr", children: [{ type: "td", backgroundColor: "rgb(999,2,3)", children: [{ text: "cell" }] }] }] },
      { id: "bad-chart", type: "barchart", labels: ["A"], datasets: [{ data: [1], color: "not-a-color" }] },
    ] as any)
    expect(result.source).toContain("bad link")
    expect(result.source).not.toContain("javascript:")
    expect(result.source).toContain("Image unavailable")
    expect(result.source).toContain("width: 100%")
    expect(result.diagnostics.map((diagnostic) => diagnostic.message).join("\n")).toMatch(/unsafe link|color|font size|font family|width|background/i)
    expect(result.source).toContain("#pad(left: 3em)")
    expect(result.source).toContain("#set par(leading: 1.5em)")
  })

  it("keeps the shared chart model aligned with the Typst renderer", () => {
    const model = normalizeChartData({
      title: " Results ",
      labels: [null, " B "],
      datasets: [{ label: "Series", data: [1, "bad"], color: "#ABCDEF" }, { data: [2, 3] }],
    })
    expect(model).toMatchObject({
      title: " Results ",
      labels: ["", " B "],
      datasets: [
        { label: "Series", data: [1, 0], color: "#abcdef" },
        { label: "Series", data: [2, 3] },
      ],
    })
    expect(chartColor(model.datasets[0], 0)).toBe("#abcdef")
    expect(chartColor(model.datasets[1], 1)).toBe("#EF4444")
    const { source } = plateToTypst([{ type: "barchart", ...model, children: [{ text: "" }] }] as any)
    // The chart is the shared SVG embedded as bytes, so its colors appear as escaped fill attributes.
    expect(source).toContain('format: "svg"')
    expect(source).toContain('fill=\\"#abcdef\\"')
    expect(source).toContain('fill=\\"#EF4444\\"')
  })

  it("honors publishing justification and keeps caption descendant arrays rich", () => {
    const result = plateToTypst([
      { id: "caption-table", type: "table", caption: [{ type: "p", children: [{ text: "Caption", bold: true }] }], children: [{ type: "tr", children: [{ type: "td", children: [{ text: "Cell" }] }] }] },
    ] as any, { publishing: { justify: true } })
    expect(result.source).toContain("#set par(justify: true)")
    expect(result.source).toContain("caption: [#strong[Caption]]")
  })

  it("exposes an explicit contract for all supported persisted type names", () => {
    expect(TYPST_BLOCK_TYPES).toEqual(expect.arrayContaining([
      "callout",
      "footnoteDefinition",
      "footnoteReference",
      "video",
      "media_embed",
      "drawing",
      "mermaid",
      "barchart",
    ]))
    for (const type of TYPST_BLOCK_TYPES) expect(typeof typstNodeRenderers[type]).toBe("function")
  })
})

describe("source map audit regressions", () => {
  it("maps a cover to its rendered source rather than the body page setup", () => {
    const result = plateToTypst([{ id: "body", type: "p", children: [{ text: "Body text" }] }] as any, { publishing: { coverPage: { enabled: true, title: "Unique cover title" } } } as any)
    const cover = result.sourceMap.find((entry) => entry.blockId === "__cover__")!
    const lines = result.source.split("\n")
    expect(lines.slice(cover.startLine - 1, cover.endLine).join("\n")).toContain("Unique cover title")
    const body = result.sourceMap.find((entry) => entry.blockId === "body")!
    expect(lines.slice(body.startLine - 1, body.endLine).join("\n")).toBe("Body text")
  })
})

it("preserves ragged table rows and cells below rowspans", () => {
  const cell = (text: string, extra = {}) => ({ type: "td", ...extra, children: [{ type: "p", children: [{ text }] }] })
  const source = plateToTypst([{ id: "table", type: "table", children: [
    { type: "tr", children: [cell("A", { rowSpan: 2 }), cell("B")] },
    { type: "tr", children: [cell("C")] },
    { type: "tr", children: [cell("D")] },
    { type: "tr", children: [cell("E"), cell("F")] },
  ] }] as any).source
  expect(source).toContain("table.cell(x: 1, y: 1)[C]")
  expect(source).toContain("table.cell(x: 0, y: 2)[D]")
  expect(source).toContain("table.cell(x: 0, y: 3)[E]")
})


describe('Browser audit PDF regressions', () => {
  const p = (text = '') => ({ type: 'p', children: [{ text }] });
  const cell = (extra = {}) => ({ type: 'td', ...extra, children: [p()] });
  const table = (extra = {}, cells = [cell()]) => ({ id: 'table', type: 'table', ...extra, children: [{ type: 'tr', size: 195, children: cells }] });
  it('B06: empty table cells remain empty content without unsupported paragraph fallbacks', () => {
    const { source, diagnostics } = plateToTypst([table()] as any);
    expect(source).not.toContain('Unsupported');
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    expect(source).toContain('table.cell(x: 0, y: 0)[]');
  });
  it('B31: canonical lowercase merged cell spans reserve occupied columns', () => {
    const value = table({}, [cell({ colspan: 2, rowspan: 2 }), cell()]);
    value.children.push({ type: 'tr', size: 0, children: [cell()] });
    const { source } = plateToTypst([value] as any);
    expect(source).toContain('colspan: 2, rowspan: 2');
    expect(source).toContain('table.cell(x: 2, y: 1)');
  });
  it('B31: existing imported cells retain spans stored in Plate attributes', () => {
    const value = table({}, [cell({ attributes: { colspan: '2', rowspan: '2' } }), cell()]);
    value.children.push({ type: 'tr', size: 0, children: [cell()] });
    const { source } = plateToTypst([value] as any);
    expect(source).toContain('colspan: 2, rowspan: 2');
    expect(source).toContain('table.cell(x: 2, y: 1)');
  });
  it('B32: resized row heights retain CSS pixel dimensions in PDF', () => {
    expect(plateToTypst([table()] as any).source).toContain('rows: (146.25pt,)');
  });
  it('B33: no-borders overrides each default cell edge', () => {
    const borders = Object.fromEntries(['top','right','bottom','left'].map(edge => [edge, { size: 0 }]));
    expect(plateToTypst([table({}, [cell({ borders })])] as any).source).toContain('stroke: (top: none, right: none, bottom: none, left: none)');
  });
  it('B27/B28: custom border paint, thickness and alignment survive PDF', () => {
    expect(plateToTypst([table({}, [cell({ align: 'right', borders: { top: { size: 3, color: 'rgb(255, 0, 0)' } } })])] as any).source).toContain('align: right, stroke: (top: (paint: rgb("#ff0000"), thickness: 2.25pt))');
  });
  it('B50: partially resized table columns fit as proportional tracks', () => {
    const source = plateToTypst([table({ colSizes: [undefined, undefined, 474] }, [cell(),cell(),cell()])] as any).source;
    expect(source).toContain('columns: (120fr, 120fr, 474fr,)');
    expect(source).not.toContain('474pt');
  });
  it('B12: image height is constrained to the printable page and preserves aspect ratio', () => {
    const source = plateToTypst([{ id: 'portrait', type: 'img', url: '/portrait.png', width: 600, children: [{ text: '' }] }] as any).source;
    expect(source).toContain('width: 450pt');
    expect(source).toContain('measure(pic, width: size.width).height > 242mm');
    expect(source).toContain('height: 242mm, fit: "contain"');
  });
  it('B16: aligned tagged equations use equation numbering instead of an unsupported LaTeX tag', () => {
    const source = plateToTypst([{ id: 'math', type: 'equation', texExpression: String.raw`\begin{aligned}x&=1\\y&=2\end{aligned}\tag{QA}`, children: [{ text: '' }] }] as any).source;
    expect(source).toContain('math.equation(block: true, numbering: (..nums) => [(QA)]');
    expect(source).not.toContain('\\tag');
  });
  it('B17: repeated references share the same PDF footnote content and label', () => {
    const ref = { type: 'footnoteReference', identifier: '1', children: [{ text: '' }] };
    const value = [{ id: 'refs', type: 'p', children: [ref, { text: ' again ' }, { ...ref }] }, { id: 'note', type: 'footnoteDefinition', identifier: '1', children: [p('Unique note')] }];
    const source = plateToTypst(value as any).source;
    expect(source.match(/Unique note/g)).toHaveLength(1);
    expect(source).toContain('#footnote(<underleaf-note-1>)');
  });
  it('B20: completed tasks retain their muted strikethrough formatting', () => {
    expect(plateToTypst([{ ...p('Done'), id: 'task', listStyleType: 'todo', checked: true }] as any).source).toContain('☑ #text(fill: luma(120))[#strike[Done]]');
  });
  it('B21: explicit list restarts generate separate numbered runs', () => {
    const source = plateToTypst([{ ...p('Five'), id: 'five', listStyleType: 'decimal', listRestart: 5 }, { ...p('Nine'), id: 'nine', listStyleType: 'decimal', listRestart: 9 }] as any).source;
    expect(source).toContain('start: 5'); expect(source).toContain('start: 9');
  });
});

it('B73: finite chart extremes produce finite axes and proportional bars in Typst', () => {
  const { source } = plateToTypst([{ id: 'extreme', type: 'barchart', labels: ['Max', 'Min'], datasets: [{ data: [1.7e308, -1.7e308] }], children: [{ text: '' }] }] as any)
  expect(source).not.toMatch(/NaN|Infinity/)
  // Both bars are drawn with equal, finite heights on either side of zero.
  const heights = [...source.matchAll(/<rect [^>]*height=\\"([\d.]+)\\"[^>]*fill=\\"#3B82F6\\"/g)].map((match) => Number(match[1]))
  expect(heights).toHaveLength(2)
  expect(heights[0]).toBeCloseTo(heights[1]!)
})
it('B74: nested code syntax elements retain their text in PDF source', () => {
  const { source } = plateToTypst([{ id: 'code', type: 'code_block', lang: 'js', children: [{ type: 'code_line', children: [{ type: 'code_syntax', children: [{ text: 'const' }] }, { text: ' sample = 42;' }] }] }] as any)
  expect(source).toContain('const sample = 42;')
})

it('front matter prints after the page setup and fills an empty cover from its values', () => {
  const body = [{ id: 'body', type: 'p', children: [{ text: 'Body text' }] }] as any
  const frontMatter = { title: 'Front Title', authors: [{ name: 'Ada Lovelace' }], abstract: 'Short abstract.' }
  const withFrontMatter = plateToTypst(body, { publishing: { frontMatter } as any })
  expect(withFrontMatter.source).toContain('Front Title')
  expect(withFrontMatter.source.indexOf('#set page(')).toBeLessThan(withFrontMatter.source.indexOf('Front Title'))
  expect(withFrontMatter.source.indexOf('Front Title')).toBeLessThan(withFrontMatter.source.indexOf('Body text'))
  expect(plateToTypst(body, { publishing: { frontMatter: { title: '  ' } } as any }).source).not.toContain('#align(center)')
  const covered = plateToTypst(body, { publishing: { frontMatter, coverPage: { enabled: true } } as any })
  expect(covered.source.match(/Front Title/g)).toHaveLength(2)
  expect(withFrontMatter.diagnostics).toEqual([])
})

it('two-column and chapter-break publishing settings reach the page setup', () => {
  const body = [{ id: 'h', type: 'h1', children: [{ text: 'Chapter' }] }] as any
  const plain = plateToTypst(body).source
  expect(plain).not.toContain('columns: 2')
  expect(plain).not.toContain('pagebreak(weak: true)')
  const conference = plateToTypst(body, { publishing: { columns: 2, chapterBreaks: true } as any }).source
  expect(conference).toContain('columns: 2,')
  expect(conference).toContain('#set columns(gutter')
  expect(conference).toContain('#show heading.where(level: 1)')
  expect(plateToTypst(body, { publishing: { columns: 1, chapterBreaks: false } as any }).source).not.toContain('columns: 2')
})
