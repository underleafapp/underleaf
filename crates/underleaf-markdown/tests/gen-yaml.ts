// Records frontMatterYaml: bun crates/underleaf-markdown/tests/gen-yaml.ts
import { writeFileSync } from "node:fs"
import { frontMatterYaml, parseFrontMatter } from "../../../packages/document-core/src/front-matter"

const cases = [
  { name: "empty", frontMatter: undefined },
  { name: "title only", frontMatter: { title: "Hello" } },
  { name: "needs quotes", frontMatter: { title: "A: B", subtitle: "  padded  ", date: "2026", keywords: ["a, b", "c", "true", "12"] } },
  { name: "authors", frontMatter: { title: "Paper", authors: [{ name: "Ada", affiliations: [0], email: "ada@x.org", orcid: "0000-0002-1825-0097", corresponding: true }, { name: "Bo", affiliations: [0, 1] }, { name: "Cy" }], affiliations: ["MIT, Cambridge", "Oxford"], abstract: "Para one.\n\nPara two.", keywords: ["x", "y"] } },
  { name: "numbered", frontMatter: { title: "N" }, numberSections: true },
  { name: "numbered without block", frontMatter: undefined, numberSections: true },
  { name: "max pages", frontMatter: { title: "N" }, maxPages: 1 },
  { name: "cover", frontMatter: { title: "C" }, coverPage: { enabled: true, title: "Cover", author: "Me", college: "MIT", lines: [{ label: "Course", value: "CS1" }, { label: "", value: "plain" }], logo: "data:x" } },
  { name: "cover only", frontMatter: undefined, coverPage: { enabled: true } },
  { name: "cover off", frontMatter: { title: "C" }, coverPage: { enabled: false, title: "x" } },
  { name: "invalid front matter", frontMatter: { title: 5 } },
  { name: "unicode", frontMatter: { title: "Résumé 文档 \"q\" \\", subtitle: "tab\there" } },
]
const out = cases.map((c) => {
  const parsed = parseFrontMatter(c.frontMatter)
  return { ...c, parsed: parsed ?? null, plain: frontMatterYaml(parsed, c.numberSections, c.coverPage, c.maxPages), quoted: frontMatterYaml(parsed, c.numberSections, c.coverPage, c.maxPages, { quoted: true }) }
})
writeFileSync(new URL("./yaml.json", import.meta.url), JSON.stringify(out, null, 1))
console.log(out.length)
