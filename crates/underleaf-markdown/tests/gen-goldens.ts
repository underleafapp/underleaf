// Records what the TypeScript serializer writes for a set of nodes:
//   bun crates/underleaf-markdown/tests/gen-goldens.ts
import { writeFileSync } from "node:fs"
import { underleafMarkdown } from "../../../packages/document-export/src/headless-underleaf-markdown"
import { joinBlocks, serializeBlocks } from "../../../packages/document-export/src/underleaf-md-blocks"

const t = (text: string, marks: Record<string, unknown> = {}) => ({ text, ...marks })
const p = (id: string, ...children: unknown[]) => ({ id, type: "p", children })
const void_ = [{ text: "" }]
const cell = (id: string, text: string, align?: string) => ({ id, type: id.startsWith("h") ? "th" : "td", children: [{ type: "p", ...(align ? { align } : {}), children: [t(text)] }] })
const cases: { name: string; nodes: unknown[] }[] = [
  { name: "bibliography fence", nodes: [{ id: "bib", type: "bibliography", style: "apa", title: "Works Cited", entries: [{ key: "k1", type: "article", title: "One", authors: ["Doe, J."], year: 2020, venue: "Nature", pages: "1-9", doi: "10.1000/x" }, { key: "k2", type: "web", title: "Two {braces} & more", url: "https://a.org/x", accessed: "2020-01-02" }], children: [{ text: "" }] }] },
  { name: "bibliography default", nodes: [{ id: "bib", type: "bibliography", entries: [{ key: "k1", type: "book", title: "One", publisher: "P", editors: ["Roe, R."], month: 3, year: 1999 }], children: [{ text: "" }] }] },
  { name: "bibliography hyphen title falls back", nodes: [{ id: "bib", type: "bibliography", title: "Self-cited", entries: [{ key: "k1", type: "book", title: "One" }], children: [{ text: "" }] }] },
  { name: "bibliography empty falls back", nodes: [{ id: "bib", type: "bibliography", entries: [], children: [{ text: "" }] }] },
  { name: "bibliography backticks", nodes: [{ id: "bib", type: "bibliography", entries: [{ key: "k1", type: "misc", title: "Has ``` fence" }], children: [{ text: "" }] }] },
  { name: "plain paragraph", nodes: [p("a", t("Hello world"))] },
  { name: "marks", nodes: [p("a", t("a "), t("bold", { bold: true }), t(" and "), t("both", { bold: true, italic: true }), t(" end", {}))] },
  { name: "strike and code", nodes: [p("a", t("x", { strikethrough: true }), t(" "), t("let a = `1`", { code: true }))] },
  { name: "escapes", nodes: [p("a", t("1*2 [x] <y> {z} $5 ~t~ a_b _c_ @who & &amp; end\\"))] },
  { name: "line start escapes", nodes: [p("a", t("# not a heading")), p("b", t("- not a list")), p("c", t("1. not a list")), p("d", t("Table: nope"))] },
  { name: "trailing space inside mark", nodes: [p("a", t("word ", { bold: true }), t("next"))] },
  { name: "unsupported mark falls back", nodes: [p("a", t("x", { underline: true }))] },
  { name: "headings", nodes: [{ id: "h", type: "h2", children: [t("Title")] }, { id: "i", type: "h6", children: [t("Small")] }] },
  { name: "link", nodes: [p("a", t("see "), { type: "a", url: "https://e.com/a b", title: "T", children: [t("here")] })] },
  { name: "inline math", nodes: [p("a", t("x "), { type: "inline_equation", texExpression: "a^2", children: void_ }, t(" y"))] },
  { name: "footnote ref", nodes: [p("a", t("x"), { type: "footnoteReference", identifier: "1", children: void_ })] },
  { name: "refs", nodes: [p("a", t("see "), { type: "ref", target: "sec-a", children: void_ }, t(" and "), { type: "ref", target: "fig-b", form: "number", children: void_ }, t(" p"), { type: "ref", target: "c", form: "page", children: void_ })] },
  { name: "ref continues", nodes: [p("a", { type: "ref", target: "x", children: void_ }, t("text"))] },
  { name: "cites", nodes: [p("a", t("as "), { type: "cite", keys: ["smith2020", "doe:21"], locator: "p. 3", children: void_ }, t(" and "), { type: "cite", keys: ["k"], form: "prose", children: void_ })] },
  { name: "list", nodes: [
    { id: "l1", type: "p", indent: 1, listStyleType: "disc", children: [t("one")] },
    { id: "l2", type: "p", indent: 2, listStyleType: "disc", children: [t("nested")] },
    { id: "l3", type: "p", indent: 1, listStyleType: "decimal", children: [t("first")] },
    { id: "l4", type: "p", indent: 1, listStyleType: "decimal", children: [t("second")] },
    { id: "l5", type: "p", indent: 1, listStyleType: "todo", checked: true, children: [t("done")] },
    { id: "l6", type: "p", indent: 1, listStyleType: "todo", children: [t("open")] },
    p("after", t("tail")),
  ] },
  { name: "list indent jump", nodes: [{ id: "l1", type: "p", indent: 3, listStyleType: "disc", children: [t("skip")] }] },
  { name: "blockquote", nodes: [{ id: "q", type: "blockquote", children: [p("q1", t("one\ntwo")), p("q2", t("three"))] }] },
  { name: "hr", nodes: [{ id: "r", type: "hr", children: void_ }] },
  { name: "equation", nodes: [{ id: "e", type: "equation", texExpression: "E=mc^2", children: void_ }, { id: "e2", type: "equation", texExpression: "a\n$$ b", children: void_ }] },
  { name: "image", nodes: [{ id: "i", type: "img", url: "assets/a.png", caption: [t("A [fig]")], children: void_ }, { id: "i2", type: "img", url: "a (1).png", children: void_ }] },
  { name: "table", nodes: [{ id: "t", type: "table", caption: [t("Results")], children: [{ type: "tr", children: [cell("h1", "A", "left"), cell("h2", "B|C", "right")] }, { type: "tr", children: [cell("c1", "1", "left"), cell("c2", "2", "right")] }] }] },
  { name: "table misaligned falls back", nodes: [{ id: "t", type: "table", children: [{ type: "tr", children: [cell("h1", "A", "left")] }, { type: "tr", children: [cell("c1", "1", "right")] }] }] },
  { name: "code block", nodes: [{ id: "c", type: "code_block", lang: "rust", children: [{ type: "code_line", children: [t("fn main() {}")] }, { type: "code_line", children: [t("```x")] }] }] },
  { name: "footnote definition", nodes: [{ id: "f", type: "footnoteDefinition", identifier: "1", children: [{ type: "p", children: [t("Note text")] }] }] },
  { name: "theorem", nodes: [{ id: "th", type: "theorem", kind: "lemma", title: "Main", children: [p("tp", t("Body"))] }] },
  { name: "theorem empty body", nodes: [{ id: "th", type: "theorem", kind: "proof", children: [{ type: "p", children: void_ }] }] },
  { name: "callout inline", nodes: [{ id: "k", type: "callout", variant: "tip", title: "Hint", children: [t("Use "), t("this", { bold: true })] }] },
  { name: "callout blocks", nodes: [{ id: "k", type: "callout", variant: "warning", children: [p("kp", t("One")), { id: "kh", type: "h3", children: [t("Two")] }] }] },
  { name: "columns", nodes: [{ id: "cg", type: "column_group", children: [{ id: "c1", type: "column", width: "50%", children: [p("a", t("left"))] }, { id: "c2", type: "column", width: "50%", children: [p("b", t("right"))] }] }] },
  { name: "chart falls back", nodes: [{ id: "ch", type: "barchart", labels: ["a"], datasets: [], children: void_ }] },
  { name: "chart rows", nodes: [{ id: "ch", type: "barchart", chartType: "bar", labels: ["a", "b"], datasets: [{ label: "x", data: [1, 2] }, { label: "y", data: [3, 4] }], children: void_ }] },
  { name: "plot", nodes: [{ id: "pl", type: "plot", functions: [{ expression: "sin(x)" }], xMin: 0, xMax: 6.28, children: void_ }] },
  { name: "mermaid with theme", nodes: [{ id: "m", type: "mermaid", source: "graph TD\nA-->B", theme: "dark", children: void_ }] },
  { name: "drawing of shapes", nodes: [{ id: "d", type: "drawing", shapes: [{ id: "s", kind: "rect" }], strokes: [{ shapeId: "s", points: [] }], children: void_ }, { id: "d2", type: "drawing", shapes: [], strokes: [{ points: [] }], children: void_ }] },
  { name: "entry kind first", nodes: [{ id: "en", type: "entry", title: "T", kind: "memo", children: void_ }] },
  { name: "no id falls back", nodes: [{ type: "p", children: [t("x")] }] },
  { name: "unknown block falls back", nodes: [{ id: "x", type: "date", date: "2026-01-01", children: void_ }] },
  { name: "sentinel stripped", nodes: [p("a", t("ab"))] },
]
const out = cases.map((c) => {
  const blocks = serializeBlocks(c.nodes)
  const verified = underleafMarkdown.serializeBlocks(c.nodes)
  return { ...c, verified: verified.map((b) => ({ markdown: b.markdown, joinPrevious: b.joinPrevious, fenced: b.fenced, id: b.id ?? null })), blocks: blocks.map((b) => ({ markdown: b.markdown, joinPrevious: b.joinPrevious, fenced: b.fenced, id: b.id ?? null })), joined: joinBlocks(blocks) }
})
writeFileSync(new URL("goldens.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
console.log(`${out.length} cases`)
