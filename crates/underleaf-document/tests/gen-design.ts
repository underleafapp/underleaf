// bun crates/underleaf-document/tests/gen-design.ts
import { writeFileSync } from "node:fs"
import { designIssues, enforceAgentDesignPolicy } from "../../../packages/document-core/src/design-policy"
const e = [{ text: "" }]
const p = (id: string, children: unknown[]) => ({ id, type: "p", children })
const t = (text: string, extra: Record<string, unknown> = {}) => ({ text, ...extra })
const h = (id: string, level: number, text: string) => ({ id, type: `h${level}`, children: [t(text)] })
const state = (content: unknown[], publishing: Record<string, unknown> = {}) => ({ title: "T", content, publishing, variables: [] })

const policy = [
  { name: "no change", before: state([p("a", [t("x")])]), after: state([p("a", [t("x")])]) },
  { name: "strip color mark", before: state([p("a", [t("x")])]), after: state([p("a", [t("x", { color: "red", bold: true })])]) },
  { name: "keep existing color", before: state([p("a", [t("x", { color: "red" })])]), after: state([p("a", [t("x", { color: "red" }), t(" y", { color: "blue" })])]) },
  { name: "strip element style", before: state([]), after: state([{ id: "b", type: "p", fontSize: 20, style: "x", css: "y", children: [t("x")] }]) },
  { name: "bibliography style kept", before: state([]), after: state([{ id: "bib", type: "bibliography", style: "ieee", entries: [], children: e }]) },
  { name: "hr color token", before: state([]), after: state([{ id: "r", type: "hr", color: "accent", children: e }, { id: "r2", type: "hr", color: "red", children: e }]) },
  { name: "mermaid theme", before: state([]), after: state([{ id: "m", type: "mermaid", source: "x", theme: "dark", children: e }]) },
  { name: "chart colors", before: state([]), after: state([{ id: "c", type: "barchart", labels: [], datasets: [{ data: [1], color: "#ff0000" }, { data: [2], color: "accent" }, { data: [3], colors: ["red", "series-1"] }], children: e }]) },
  { name: "blank paragraphs", before: state([p("a", [t("x")])]), after: state([p("a", [t("x")]), p("b", [t("")]), p("c", [t("")]), p("d", [t(" ")])]) },
  { name: "repeated breaks", before: state([]), after: state([{ id: "x", type: "pagebreak", children: e }, { id: "y", type: "pagebreak", children: e }, { id: "z", type: "hr", children: e }]) },
  { name: "clamp font", before: state([], { fontSize: 11 }), after: state([], { fontSize: 30, lineSpacing: 0.5 }) },
  { name: "clamp unchanged", before: state([], { fontSize: 30 }), after: state([], { fontSize: 30 }) },
  { name: "publishing ok", before: state([], {}), after: state([], { fontSize: 12, margin: "wide" }) },
]
const lintContent = (cases: Array<[string, unknown[], Record<string, unknown>?]>) => cases.map(([name, content, publishing]) => ({ name, content, publishing: publishing ?? {}, issues: designIssues(content, publishing ?? {}) }))
const long = (n: number) => "word ".repeat(n)
const lint = lintContent([
  ["empty heading", [h("h", 1, ""), p("a", [t("x")])]],
  ["heading skip", [h("a", 1, "A"), p("p", [t("x")]), h("b", 3, "B"), p("q", [t("y")])]],
  ["long heading", [h("a", 1, "x".repeat(101)), p("p", [t("x")])]],
  ["manual numbering", [h("a", 1, "1 Introduction"), p("p", [t("x")]), h("b", 2, "2.1 Method"), p("q", [t("y")])], { headingNumbering: "1" }],
  ["numbering off", [h("a", 1, "1 Introduction"), p("p", [t("x")])]],
  ["emoji", [h("a", 1, "Launch 🚀"), p("p", [t("x")])]],
  ["empty section", [h("a", 1, "A"), h("b", 1, "B"), p("p", [t("x")])]],
  ["toc heading", [h("a", 1, "Contents"), { id: "toc", type: "toc", children: e }]],
  ["column heading skip", [h("a", 1, "A"), { id: "cg", type: "column_group", children: [{ id: "col", type: "column", children: [h("deep", 3, "Deep")] }] }]],
  ["blank run", [p("a", [t("")]), p("b", [t("")]), p("c", [t("")])]],
  ["wall of text", [p("a", [t("x".repeat(1501))])]],
  ["all caps", [p("a", [t("THIS PARAGRAPH IS WRITTEN ENTIRELY IN CAPITAL LETTERS TO SHOUT")])]],
  ["bold paragraph", [p("a", [t("Everything here is bold and long enough to matter for the lint rule ok.", { bold: true })])]],
  ["literal html", [p("a", [t("see <span>x</span>")]), p("b", [t("::: {.callout}")])]],
  ["code leaf html", [p("a", [t("<div>", { code: true })]), { id: "cb", type: "code_block", children: [{ type: "code_line", children: [t("<div>")] }] }]],
  ["callout stack", [{ id: "c1", type: "callout", children: [p("x", [t("a")])] }, { id: "c2", type: "callout", children: [p("y", [t("b")])] }]],
  ["callout overuse", Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, type: "callout", children: [p(`x${i}`, [t("a")])] }))],
  ["pie overload", [{ id: "c", type: "barchart", chartType: "pie", labels: Array.from({ length: 8 }, (_, i) => `l${i}`), datasets: [{ data: [] }], children: e }]],
  ["series overload", [{ id: "c", type: "barchart", labels: [], datasets: Array.from({ length: 7 }, () => ({ data: [] })), children: e }]],
  ["bar categories", [{ id: "c", type: "barchart", labels: Array.from({ length: 30 }, (_, i) => `l${i}`), datasets: [], children: e }]],
  ["wide table", [{ id: "t", type: "table", children: [{ type: "tr", children: Array.from({ length: 9 }, () => ({ type: "td", children: [p("z", [t("c")])] })) }] }]],
  ["drawing colors", [{ id: "d", type: "drawing", strokes: [], shapes: [{ kind: "line", color: "#111" }, { kind: "line", color: "#222" }, { kind: "line", color: "#333", fill: "#444" }, { kind: "line", fill: "#555" }], children: e }]],
  ["clean", [h("a", 1, "Title"), p("p", [t("Fine text.")])]],
])
const out = { policy: policy.map((c) => ({ ...c, result: enforceAgentDesignPolicy(c.before as never, c.after as never) })), lint }
writeFileSync(new URL("design.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`)
console.log(policy.length, lint.length)
