// bun crates/underleaf-check/tests/gen-check.ts
import { writeFileSync } from "node:fs"
import { checkDocument } from "../../../packages/document-export/src/document-check"
const e = [{ text: "" }]
const t = (text: string) => ({ text })
const p = (id: string, text: string) => ({ id, type: "p", children: [t(text)] })
const h = (id: string, level: number, text: string) => ({ id, type: `h${level}`, children: [t(text)] })
const cases: Array<{ name: string; content: unknown; publishing?: Record<string, unknown> }> = [
  { name: "clean", content: [h("a", 1, "Intro"), p("b", "Some text here.")] },
  { name: "file and retired", content: [p("a", "x"), { id: "f", type: "file", url: "x", name: "n", children: e }, { id: "v", type: "video", url: "https://x.org/v", children: e }, { id: "t", type: "toggle", children: [p("i", "in")] }] },
  { name: "broken ref and cite", content: [{ id: "a", type: "p", children: [t("see "), { type: "ref", id: "r", target: "nope", children: e }, { type: "cite", id: "c", keys: ["zzz"], children: e }] }] },
  { name: "valid equation", content: [{ id: "e", type: "equation", texExpression: "x^2 + y^2 = z^2", children: e }, { id: "q", type: "p", children: [t("a "), { type: "inline_equation", texExpression: "\\alpha", children: e }] }] },
  { name: "tagged equation", content: [{ id: "e", type: "equation", texExpression: "a = b \\tag{7}", children: e }] },
  { name: "front matter bad", content: [p("a", "x")], publishing: { frontMatter: { title: "T", authors: [{ name: "A", affiliations: [0, 3] }, { name: "B", affiliations: [3] }], keywords: ["k"] } } },
  { name: "front matter invalid", content: [p("a", "x")], publishing: { frontMatter: { title: "T", authors: [{ name: "A", orcid: "no" }] } } },
  { name: "front matter wrong key", content: [p("a", "x")], publishing: { frontMatter: { bogus: 1 } } },
  { name: "design", content: [h("a", 1, ""), h("b", 3, "Skipped"), p("c", "x".repeat(10)), { id: "d", type: "p", children: [{ text: "colored", color: "red" }] }], publishing: { fontSize: 20 } },
  { name: "schema invalid", content: [{ id: "a", type: "nonsense", children: e }, p("b", "ok")] },
  { name: "schema bad chart", content: [{ id: "a", type: "barchart", labels: [1], datasets: [], children: e }] },
  { name: "duplicate ids", content: [p("a", "x"), p("a", "y")] },
  { name: "not an array", content: { nope: true } },
]
writeFileSync(new URL("./check.json", import.meta.url), JSON.stringify(cases.map((c) => ({ ...c, publishing: c.publishing ?? null, result: checkDocument(c.content, c.publishing) })), null, 1))
console.log(cases.length, "cases")
