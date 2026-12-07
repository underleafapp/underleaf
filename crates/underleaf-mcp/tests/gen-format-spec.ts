// Records format-spec reports from the TypeScript evaluator:
//   bun crates/underleaf-mcp/tests/gen-format-spec.ts
import { writeFileSync } from "node:fs"
import { evaluateFormatSpec } from "../../../packages/document-core/src/format-spec"
import { BUILTIN_FORMAT_SPECS } from "../../../packages/document-core/src/format-spec-builtin"
import { fontIdForStoredValue } from "../../../packages/document-export/src/fonts"

const p = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })
const h = (id: string, type: string, text: string) => ({ id, type, children: [{ text }] })
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ")
const bib = (id: string, style?: string) => ({ id, type: "bibliography", children: [{ text: "" }], entries: [{ key: "a", type: "article", fields: { title: "T", author: "A", year: "2020" } }], ...(style ? { style } : {}) })
const documents = [
  { content: [p("p1", "Hello world")], publishing: {} },
  { content: [h("h1", "h1", "1. Introduction"), p("p1", words(400)), h("h2", "h2", "Related   Work"), { id: "i1", type: "img", children: [{ text: "" }], url: "x.png" }, { id: "t1", type: "table", caption: [{ text: "  " }], children: [] }, { id: "i2", type: "img", caption: [{ text: "Fig" }], children: [{ text: "" }] }, bib("b1", "apa"), p("p2", "See @nothing and [@nokey].")], publishing: { paperSize: "letter", margin: "wide", columns: 2, fontSize: 9, lineSpacing: 0.2, style: { bodyFont: "inter" } } },
  { content: [p("p1", words(50)), { id: "c1", type: "code_block", children: [{ text: words(900) }] }, { id: "i1", type: "img", caption: "text caption", children: [{ text: "" }] }], publishing: { margin: "compact", theme: "editorial", fontSize: 13, frontMatter: { title: " A Title ", authors: [{ name: "Ann" }], abstract: words(320), keywords: ["a"] } } },
  { content: [bib("b1"), bib("b2"), h("h1", "h1", "REFERENCES")], publishing: { style: { bodyFont: "lora" }, lineSpacing: 1, frontMatter: { abstract: "short", keywords: [] } } },
]
const specs: unknown[] = [
  ...BUILTIN_FORMAT_SPECS,
  { id: "mine", name: "Mine", page: { columns: 2, margin: { exactMm: 25 } }, length: { maxPages: 3, maxWords: 100, maxAbstractWords: 10 } },
  { id: "all", name: "All", page: { sizes: ["a4"], margin: { minMm: 30 }, columns: 1 }, type: { fonts: ["lora", "latin-modern-roman"], fontSizePt: { max: 10 }, lineHeight: { min: 1.5, max: 2 } }, structure: { frontMatter: ["title", "authors", "abstract", "keywords"], headings: ["Introduction", "related work", "Conclusion"], bibliography: false, citationStyle: "ieee" }, integrity: { noUnresolvedReferences: true, noLayoutOverflow: true, captions: true } },
  { id: "bib", name: "Bib", structure: { bibliography: true, citationStyle: "apa" } },
]
const overflow = [{ code: "layout-overflow-table", severity: "warning", message: "Table too wide", path: ["t1"] }, { code: "other", severity: "info", message: "x" }]
const cases = documents.flatMap((document) => specs.flatMap((spec) => [
  { document, spec, measured: null, skipReason: "rendering was turned off" },
  { document, spec, measured: { pageCount: 12, diagnostics: overflow }, skipReason: null },
].map((c) => ({ ...c, report: evaluateFormatSpec(document, spec as never, { ...(c.measured ? { measured: c.measured as never } : {}), ...(c.skipReason ? { skipReason: c.skipReason } : {}), resolveFontId: (v) => fontIdForStoredValue(v) }) }))))
writeFileSync(new URL("format-spec.json", import.meta.url), JSON.stringify({ cases }))
console.log("recorded", cases.length)
