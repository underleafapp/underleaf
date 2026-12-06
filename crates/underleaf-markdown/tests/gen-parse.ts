// Records what the TypeScript parser returns for whole Markdown writes, with counter IDs:
//   bun crates/underleaf-markdown/tests/gen-parse.ts
import { writeFileSync } from "node:fs"
import { underleafMarkdown } from "../../../packages/document-export/src/headless-underleaf-markdown"

interface Case { name: string; source: string; context?: { existingIds?: string[]; citationKeys?: string[]; hasBibliography?: boolean; knownBareCitationsOnly?: boolean; onIdConflict?: "report" | "regenerate"; knownIds?: string[] } }
const cases: Case[] = [
  { name: "paragraphs", source: "First paragraph.\n\nSecond paragraph with *emphasis* and **bold**." },
  { name: "headings with ids", source: "# Intro {#sec-intro}\n\nText here {#p1}\n\n## Methods" },
  { name: "lists", source: "- one\n- two\n  - nested\n\n1. a\n2. b" },
  { name: "todo list", source: "- [ ] open\n- [x] done" },
  { name: "code block with id", source: "```python {#lst-a}\nprint(1)\n```" },
  { name: "code block id after", source: "```rust\nfn main() {}\n``` {#lst-b}" },
  { name: "equation", source: "$$\nE = mc^2\n$$ {#eq-1}\n\nSee @eq-1." },
  { name: "inline math and prices", source: "It costs $5 and $10, but $x^2$ is math." },
  { name: "table with caption before", source: "Table: Results {#tbl-r}\n\n| a | b |\n|---|---|\n| 1 | 2 |" },
  { name: "table with caption after", source: "| a | b |\n|---|---|\n| 1 | 2 |\n\n: Results {#tbl-s}" },
  { name: "image", source: "![A figure](a.png) {#fig-a}" },
  { name: "image anchor dropped", source: "![cap](#fig-x)" },
  { name: "blockquote", source: "> quoted text\n>\n> second" },
  { name: "footnote", source: "Text[^n] here.\n\n[^n]: The note." },
  { name: "bare citation prose", source: "As @smith2020 showed.", context: { citationKeys: ["smith2020"] } },
  { name: "bare citation unknown paste", source: "email me@example.com and @nobody", context: { knownBareCitationsOnly: true } },
  { name: "group citation", source: "Shown [@smith2020; @doe21, p. 4] clearly." },
  { name: "prose group", source: "[@a, ch. 2]{.prose} says." },
  { name: "number and page ref", source: "# Sec {#sec-a}\n\nSee -@sec-a and page @sec-a{.page}." },
  { name: "figure word before ref", source: "# Sec {#sec-a}\n\nSee Figure @sec-a now." },
  { name: "citation is reference", source: "# Sec {#sec-a}\n\nSee [@sec-a]." },
  { name: "theorem div", source: "::: {.theorem #thm-a title=\"Main\"}\nBody *text*\n:::" },
  { name: "proof div empty", source: "::: {.proof}\n:::" },
  { name: "callout one paragraph", source: "::: {.callout variant=\"tip\" title=\"Hint\"}\nUse **this**\n:::" },
  { name: "callout blocks", source: "::: {.callout}\nFirst\n\nSecond\n:::" },
  { name: "columns", source: "::: {.columns}\n::: {.column width=\"50%\"}\nleft\n:::\n::: {.column}\nright\n:::\n:::" },
  { name: "column outside columns", source: "::: {.column}\ntext\n:::" },
  { name: "unknown div", source: "::: {.nonsense}\ntext\n:::" },
  { name: "mermaid", source: "```mermaid {#fig-m caption=\"Flow\"}\ngraph TD\nA-->B\n```" },
  { name: "mermaid bad theme", source: "```mermaid theme=\"neon\"\ngraph TD\n```" },
  { name: "underleaf fence", source: "```underleaf\n{\"id\": \"u1\", \"type\": \"hr\", \"children\": [{\"text\": \"\"}]}\n```" },
  { name: "underleaf fence void", source: "```underleaf\n{\"id\": \"t1\", \"type\": \"toc\"}\n```" },
  { name: "underleaf fence bad json", source: "```underleaf\n{nope\n```" },
  { name: "front matter", source: "---\ntitle: Paper\nauthor:\n  - name: Ada\n---\n\nBody" },
  { name: "front matter unknown key", source: "---\ntitle: Paper\nlicense: MIT\n---\n\nBody" },
  { name: "duplicate ids", source: "One {#same}\n\nTwo {#same}" },
  { name: "existing id conflict report", source: "One {#taken}", context: { existingIds: ["taken"] } },
  { name: "existing id conflict regenerate", source: "One {#taken}", context: { existingIds: ["taken"], onIdConflict: "regenerate" } },
  { name: "orphan id", source: "{#nothing}" },
  { name: "escaped fence lint", source: "\\`\\`\\`python\ncode\n\\`\\`\\`" },
  { name: "empty", source: "" },
  { name: "hr and html", source: "---\n\n<div>raw</div>" },
  { name: "tex math delimiters", source: "Inline \\(x^2\\) and\n\n\\[\ny = 1\n\\]" },
  { name: "chart fence", source: "```chart {#c1 caption=\"Sales\"}\n{\"chartType\":\"bar\",\"labels\":[\"a\",\"b\"],\"datasets\":[{\"label\":\"s\",\"data\":[1,2]}]}\n```" },
  { name: "chart chartjs habits", source: "```chart\n{\"type\":\"line\",\"categories\":[\"a\"],\"series\":[{\"name\":\"s\",\"values\":[3]}],\"xLabel\":\"X\",\"yAxis\":{\"title\":\"Y\"},\"legend\":true}\n```" },
  { name: "chart node shape", source: "```chart\n{\"id\":\"cc\",\"type\":\"barchart\",\"labels\":[],\"datasets\":[],\"children\":[{\"text\":\"\"}]}\n```" },
  { name: "chart bad json", source: "```chart\n{oops\n```" },
  { name: "chart not object", source: "```chart\n[1]\n```" },
  { name: "chart invalid", source: "```chart\n{\"labels\":[1]}\n```" },
  { name: "chart unknown field", source: "```chart\n{\"labels\":[],\"datasets\":[],\"range\":[0,1],\"bogus\":1}\n```" },
  { name: "chart ignored attribute", source: "```chart {#c2 colour=red width=60%}\n{\"labels\":[],\"datasets\":[]}\n```" },
  { name: "chart structural", source: "```chart\n{\"id\":\"bad id\",\"labels\":[],\"datasets\":[]}\n```" },
  { name: "plot fence", source: "```plot {#p1}\n{\"functions\":[\"sin(x)\",{\"expression\":\"x^2\",\"label\":\"sq\"}],\"xMin\":-3,\"xMax\":3}\n```" },
  { name: "plot aliases", source: "```plot\n{\"series\":[{\"fn\":\"y = x\",\"name\":\"line\"}],\"x\":{\"min\":0,\"max\":4},\"yRange\":[0,1],\"range\":[-1,1]}\n```" },
  { name: "plot bad expression", source: "```plot\n{\"functions\":[\"sin(\"]}\n```" },
  { name: "plot invalid", source: "```plot\n{\"functions\":[],\"xMin\":\"a\"}\n```" },
  { name: "plot missing functions", source: "```plot\n{}\n```" },
  { name: "plot not object", source: "```plot\n\"sin(x)\"\n```" },
  { name: "entry fence", source: "```entry {#q1}\n{\"kind\":\"problem\",\"question\":\"Show $x$.\"}\n```" },
  { name: "entry node shape", source: "```entry\n{\"type\":\"entry\",\"id\":\"m1\",\"kind\":\"memo\",\"subject\":\"Move\"}\n```" },
  { name: "entry unknown row field", source: "```entry {#kpi}\n{\"kind\":\"stats\",\"figures\":[{\"value\":\"1\",\"colour\":\"red\"}]}\n```" },
  { name: "entry removed kind", source: "```entry {#job}\n{\"kind\":\"experience\"}\n```" },
  { name: "entry caption attribute", source: "```entry {#e3 caption=\"x\"}\n{\"kind\":\"problem\"}\n```" },
  { name: "entry other attribute", source: "```entry {#e4 theme=dark}\n{\"kind\":\"problem\"}\n```" },
  { name: "entry not object", source: "```entry\n3\n```" },
  { name: "bibtex with existing bibliography", source: "```bibtex\n@book{a, title={T}}\n```", context: { hasBibliography: true } },
]
let counter = 0
const out = cases.map((c) => {
  counter = 0
  const result = underleafMarkdown.parse(c.source, { ...(c.context ?? {}), idFactory: () => `id-${++counter}` } as never)
  return { ...c, result: { content: result.content, diagnostics: result.diagnostics, bibtexImports: result.bibtexImports, idConflicts: result.idConflicts, frontMatter: result.frontMatter ?? null, numberSections: result.numberSections ?? null, cover: result.cover ?? null, maxPages: result.maxPages ?? null } }
})
writeFileSync(new URL("parse.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
console.log(`${out.length} cases`)
