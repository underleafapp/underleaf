// Records what the TypeScript expander returns:  bun crates/underleaf-markdown/tests/gen-expand.ts
import { writeFileSync } from "node:fs"
import { expandMarkdownOperations } from "../../../packages/document-export/src/headless-underleaf-markdown"

const p = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })
const base = (content: unknown[], extra: Record<string, unknown> = {}) => ({ title: "Notes", content, publishing: {}, variables: [], ...extra })
const doc = base([
  { id: "h", type: "h1", children: [{ text: "Intro" }] },
  p("a", "The quick brown fox jumps."),
  p("b", "Second paragraph here, with fox again."),
  { id: "t", type: "table", children: [{ type: "tr", children: [{ type: "td", children: [{ type: "p", children: [{ text: "RSA" }] }] }, { type: "td", children: [{ type: "p", children: [{ text: "70.2" }] }] }] }] },
  { id: "c", type: "code_block", lang: "ts", children: [{ type: "code_line", children: [{ text: "const x = 1" }] }] },
])
const untitled = base([p("only", "Existing.")], { title: "Untitled" })
const numbered = base([p("only", "Existing.")], { publishing: { headingNumbering: "1" } })
const withFront = base([p("only", "Existing.")], { publishing: { frontMatter: { title: "Paper", authors: [{ name: "Ada" }], abstract: "About foxes." }, coverPage: { enabled: true, title: "Cover" } } })

interface Case { name: string; state: unknown; operations: Array<{ name: string; args: Record<string, unknown> }>; operationId?: string }
const cases: Case[] = [
  { name: "insert at end", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "New *text* here.\n\n## Sub" } }] },
  { name: "insert after", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "Inserted.", afterId: "a" } }] },
  { name: "insert before", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "Inserted.", beforeId: "a" } }] },
  { name: "insert both anchors", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "x", afterId: "a", beforeId: "b" } }] },
  { name: "insert unknown anchor", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "x", afterId: "zzz" } }] },
  { name: "insert empty", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "" } }] },
  { name: "insert extra key", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "x", bogus: 1 } }] },
  { name: "insert with id", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "Named {#mine}\n\nSee @mine." } }] },
  { name: "insert id conflict", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "Dup {#a}" } }] },
  { name: "replace one", state: doc, operations: [{ name: "replaceWithMarkdown", args: { nodeIds: ["a"], markdown: "Replaced text." } }] },
  { name: "replace keeps id", state: doc, operations: [{ name: "replaceWithMarkdown", args: { nodeIds: ["a", "b"], markdown: "One.\n\nTwo." } }] },
  { name: "replace first block", state: doc, operations: [{ name: "replaceWithMarkdown", args: { nodeIds: ["h"], markdown: "# Heading {#h}" } }] },
  { name: "replace missing", state: doc, operations: [{ name: "replaceWithMarkdown", args: { nodeIds: ["nope"], markdown: "x" } }] },
  { name: "replace non contiguous", state: doc, operations: [{ name: "replaceWithMarkdown", args: { nodeIds: ["a", "t"], markdown: "x" } }] },
  { name: "replace duplicate ids", state: doc, operations: [{ name: "replaceWithMarkdown", args: { nodeIds: ["a", "a"], markdown: "x" } }] },
  { name: "title from heading", state: untitled, operations: [{ name: "insertMarkdown", args: { markdown: "# My Paper\n\nBody", beforeId: "only" } }] },
  { name: "bibtex fence new bibliography", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "Text [@k1].\n\n```bibtex\n@book{k1, title={One}}\n```" } }] },
  { name: "bibtex fence existing bibliography", state: { ...doc, content: [...doc.content, { id: "bib", type: "bibliography", style: "ieee", entries: [{ key: "old", type: "book", title: "Old" }], children: [{ text: "" }] }] }, operations: [{ name: "insertMarkdown", args: { markdown: "See [@old] and [@k1].\n\n```bibtex\n@book{k1, title={One}}\n```" } }] },
  { name: "heading numbers dropped", state: numbered, operations: [{ name: "insertMarkdown", args: { markdown: "## 1 Intro\n\n## 2 Methods" } }] },
  { name: "proof qed", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "::: {.proof}\nTrivial. ∎\n:::" } }] },
  { name: "front matter write", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "---\ntitle: Hello\nauthor:\n  - name: Ada\nnumber-sections: true\n---\n\nBody" } }] },
  { name: "front matter repeats title", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "---\ntitle: Hello\n---\n\n# Hello\n\nBody" } }] },
  { name: "yaml replace value", state: withFront, operations: [{ name: "replaceText", args: { find: "title: Paper", replace: "title: Better Paper" } }] },
  { name: "yaml replace author", state: withFront, operations: [{ name: "replaceText", args: { find: "name: Ada", replace: "name: Ada Lovelace" } }] },
  { name: "yaml ambiguous", state: withFront, operations: [{ name: "replaceText", args: { find: "title:", replace: "heading:" } }] },
  { name: "yaml ambiguous all", state: withFront, operations: [{ name: "replaceText", args: { find: "title:", replace: "title:", all: true } }] },
  { name: "yaml remove cover", state: withFront, operations: [{ name: "replaceText", args: { find: "cover:\n  title: Cover", replace: "" } }] },
  { name: "yaml add subtitle", state: withFront, operations: [{ name: "replaceText", args: { find: "author:\n  - name: Ada", replace: "subtitle: Notes\nauthor:\n  - name: Ada" } }] },
  { name: "yaml numbering off", state: { ...withFront, publishing: { ...withFront.publishing, headingNumbering: "1" } }, operations: [{ name: "replaceText", args: { find: "number-sections: true", replace: "number-sections: false" } }] },
  { name: "yaml bad edit", state: withFront, operations: [{ name: "replaceText", args: { find: "title: Paper", replace: "title: [unclosed" } }] },
  { name: "yaml quoted form", state: withFront, operations: [{ name: "replaceText", args: { find: 'title: "Paper"', replace: 'title: "Quoted"' } }] },
  { name: "replaceText one", state: doc, operations: [{ name: "replaceText", args: { find: "quick brown", replace: "slow red" } }] },
  { name: "replaceText many no all", state: doc, operations: [{ name: "replaceText", args: { find: "fox", replace: "dog" } }] },
  { name: "replaceText all", state: doc, operations: [{ name: "replaceText", args: { find: "fox", replace: "dog", all: true } }] },
  { name: "replaceText nodeId", state: doc, operations: [{ name: "replaceText", args: { find: "fox", replace: "dog", nodeId: "b" } }] },
  { name: "replaceText missing node", state: doc, operations: [{ name: "replaceText", args: { find: "fox", replace: "dog", nodeId: "zz" } }] },
  { name: "replaceText not found", state: doc, operations: [{ name: "replaceText", args: { find: "lazy cat", replace: "x" } }] },
  { name: "replaceText near miss", state: doc, operations: [{ name: "replaceText", args: { find: "quick brown dog jumps", replace: "x" } }] },
  { name: "replaceText table row", state: doc, operations: [{ name: "replaceText", args: { find: "| RSA | 70.2 |", replace: "| RSA | 99.9 |" } }] },
  { name: "replaceText adds markdown", state: doc, operations: [{ name: "replaceText", args: { find: "quick brown fox", replace: "**bold** fox with $x^2$" } }] },
  { name: "replaceText code", state: doc, operations: [{ name: "replaceText", args: { find: "const x = 1", replace: "const x = 2" } }] },
  { name: "replaceText front matter", state: withFront, operations: [{ name: "replaceText", args: { find: "foxes", replace: "owls" } }] },
  { name: "replaceText empty find", state: doc, operations: [{ name: "replaceText", args: { find: "", replace: "x" } }] },
  { name: "updatePublishing basic", state: doc, operations: [{ name: "updatePublishing", args: { pageNumbers: true, margin: "wide" } }] },
  { name: "updatePublishing wrapped", state: doc, operations: [{ name: "updatePublishing", args: { publishing: { header: true } } }] },
  { name: "updatePublishing front matter merge", state: withFront, operations: [{ name: "updatePublishing", args: { frontMatter: { subtitle: "Sub", abstract: null } } }] },
  { name: "updatePublishing author rename", state: withFront, operations: [{ name: "updatePublishing", args: { frontMatter: { author: { name: "Bob", affiliation: "Lab" } } } }] },
  { name: "updatePublishing authors with affiliations", state: withFront, operations: [{ name: "updatePublishing", args: { frontMatter: { authors: [{ name: "Cy", affiliation: "MIT" }, { name: "Di", affiliations: ["MIT", "ETH"] }] } } }] },
  { name: "updatePublishing cover", state: withFront, operations: [{ name: "updatePublishing", args: { coverPage: { title: "New cover", variant: "minimal" } } }] },
  { name: "updatePublishing cover bad", state: withFront, operations: [{ name: "updatePublishing", args: { coverPage: { colour: "red" } } }] },
  { name: "updatePublishing cover not object", state: withFront, operations: [{ name: "updatePublishing", args: { coverPage: "yes" } }] },
  { name: "updatePublishing empty", state: doc, operations: [{ name: "updatePublishing", args: {} }] },
  { name: "updatePublishing theme", state: doc, operations: [{ name: "updatePublishing", args: { theme: "report" } }] },
  { name: "updatePublishing theme default", state: doc, operations: [{ name: "updatePublishing", args: { theme: null, pageNumbers: true } }] },
  { name: "updatePublishing theme unknown", state: doc, operations: [{ name: "updatePublishing", args: { theme: "scholarly" } }] },
  { name: "updatePublishing style", state: doc, operations: [{ name: "updatePublishing", args: { style: { accent: "#ff0000", corners: "round" } } }] },
  { name: "updatePublishing style bad", state: doc, operations: [{ name: "updatePublishing", args: { style: { accent: "#fefefe", bogus: 1 } } }] },
  { name: "updatePublishing theme and style", state: doc, operations: [{ name: "updatePublishing", args: { theme: "editorial", style: { surface: "slate", accent: "#a5b4fc" } } }] },
  { name: "updatePublishing style cleared", state: doc, operations: [{ name: "updatePublishing", args: { style: null } }] },
  { name: "native passes through", state: doc, operations: [{ name: "setTitle", args: { title: "Renamed" } }, { name: "insertMarkdown", args: { markdown: "After rename." } }] },
  { name: "batch failures", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "x", afterId: "zzz" } }, { name: "replaceText", args: { find: "nothing here", replace: "x" } }] },
  { name: "batch conflict", state: doc, operations: [{ name: "replaceText", args: { find: "quick brown", replace: "slow red" } }, { name: "replaceText", args: { find: "quick brown fox", replace: "x" } }] },
  { name: "batch forward ref", state: doc, operations: [{ name: "insertMarkdown", args: { markdown: "See @later." } }, { name: "insertMarkdown", args: { markdown: "Target {#later}" } }] },
  { name: "different operation id", state: doc, operationId: "op-two", operations: [{ name: "insertMarkdown", args: { markdown: "A\n\nB" } }] },
]
const out = cases.map((c) => {
  const result = expandMarkdownOperations(c.state as never, c.operations as never, c.operationId ?? "op-one")
  return { ...c, result }
})
writeFileSync(new URL("expand.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`)
console.log(`${out.length} cases`)
