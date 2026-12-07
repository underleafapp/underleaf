// Records what the TypeScript preprocessor returns:
//   bun crates/underleaf-markdown/tests/gen-preprocess.ts
import { writeFileSync } from "node:fs"
import { preprocessMarkdown } from "../../../packages/document-export/src/underleaf-md-preprocess"

const sources: { source: string; chat?: boolean }[] = [
  { source: "Plain paragraph" },
  { source: "A paragraph {#intro}" },
  { source: "# Heading {#sec-a}\n\nText" },
  { source: "{#solo}\n\nText" },
  { source: "$$\nE=mc^2\n$$ {#eq-1}" },
  { source: "$$ {#eq-2}\nx\n$$" },
  { source: "$$x^2 \\quad {#eq-3}$$" },
  { source: "$$a+b$$" },
  { source: "It costs $5 and $10 today, but $x$ is math." },
  { source: "```rust {#code-a}\nfn main() {}\n```" },
  { source: "```\n$5 {#not-id}\n```" },
  { source: "```chart {#fig-a}\n{\"labels\": []}\n```" },
  { source: "```chart\n{\"id\": \"fig-b\", \"labels\": []}\n```" },
  { source: "```mermaid\ngraph TD\n```\n{#fig-m}" },
  { source: "```mermaid\ngraph TD\n``` {#fig-n}" },
  { source: "```plot {#fig-p caption=\"X\" width=\"60%\"}\n{}\n```" },
  { source: "```bibtex {#refs} style=ieee\n@book{a, title={T}}\n```" },
  { source: "```underleaf\n{\"id\": \"u1\", \"type\": \"p\", \"children\": [{\"text\": \"x\"}]}\n```" },
  { source: "::: {.theorem #thm-a title=\"Main\"}\nBody with {#inner}\n:::" },
  { source: "::: {.columns}\n::: {.column width=\"50%\"}\nleft\n:::\n::: {.column}\nright\n:::\n:::" },
  { source: "::: {.nonsense}\ntext\n:::" },
  { source: "As shown by @smith2020 and [@a; @b, p. 3] and -@c, see @fig-1{.page}." },
  { source: "email me@example.com or `@code` or [link](http://x/@y)" },
  { source: "[@a, p. 3]{.prose} and [@x](url)" },
  { source: "Inline \\(x^2\\) and display:\n\n\\[\ny=1\n\\]\n\nmid \\[z\\] sentence" },
  { source: "line one\r\nline two\r\n" },
  { source: "has sentinel chars" },
  { source: "<!-- a comment -->\n\ntext", chat: true },
  { source: "![cap](a.png) {#fig-img}" },
  { source: "Table: Caption {#tbl-1}\n\n| a | b |\n|---|---|\n| 1 | 2 |" },
]
const out = sources.map(({ source, chat }) => {
  const p = preprocessMarkdown(source, chat ? { chatExport: true } : {})
  return { source, chat: chat ?? false, result: { source: p.source, fences: p.fences, citations: p.citations, declaredIds: [...p.declaredIds].sort() } }
})
writeFileSync(new URL("preprocess.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
console.log(`${out.length} cases`)
