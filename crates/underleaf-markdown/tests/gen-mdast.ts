// Records what the TypeScript Markdown deserializer returns (IDs removed):
//   bun crates/underleaf-markdown/tests/gen-mdast.ts
import { writeFileSync } from "node:fs"
import { deserializeMarkdown } from "../../../packages/document-export/src/markdown"
import { HEADLESS_STATIC_EDITOR_KIT } from "../../../packages/document-export/src/headless-editor-kit"

const sources = [
  "Hello world",
  "Two lines\nsame paragraph",
  "A *b* c **d** ~~e~~ `f`",
  "*a*\nb",
  "line one  \nline two",
  "line one\\\nline two",
  "# H1\n\n## H2\n\n###### H6",
  "Setext\n======",
  "> quote one\n>\n> quote two",
  "> lazy\ncontinuation",
  "---",
  "- a\n- b\n  - c\n- d",
  "1. one\n2. two\n3. three",
  "3. three\n4. four",
  "- [ ] todo\n- [x] done",
  "- item\n\n  second paragraph\n- next",
  "```rust\nfn main() {}\n```",
  "```js title=x\nlet a\n```",
  "```\nplain\n```",
  "    indented code",
  "| a | b |\n|:--|--:|\n| 1 | 2 |\n| *x* | `y` |",
  "[link](https://e.com \"T\") and <https://auto.com>",
  "![alt text](img.png \"cap\")",
  "text ![inline](a.png) more",
  "$x^2$ inline and\n\n$$\nE=mc^2\n$$",
  "Footnote[^1] ref\n\n[^1]: The note",
  "Escapes \\* \\_ \\$ and &amp; &copy;",
  "<div>html block</div>",
  "inline <b>html</b> here",
  "Paragraph\n\n\n\nNext",
  "visit https://example.com now",
  "* * *\n\ntext",
]
const strip = (v: unknown): unknown => Array.isArray(v) ? v.map(strip) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as object).filter(([k]) => k !== "id").sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, strip(x)])) : v
const out = sources.map((source) => ({ source, nodes: strip(deserializeMarkdown(source, HEADLESS_STATIC_EDITOR_KIT)) }))
writeFileSync(new URL("mdast.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
console.log(`${out.length} cases`)
