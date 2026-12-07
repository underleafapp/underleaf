// Records what the TypeScript engine does with a set of operation batches, so the
// Rust crate can be checked against it:  bun crates/underleaf-document/tests/gen-goldens.ts
import { writeFileSync } from "node:fs"
import { applyNativeDocumentOperations } from "../../../packages/document-core/src/operations"
import { canonicalJson, digest } from "../../../packages/document-core/src/digest"

const p = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })
const base = () => ({ title: "Untitled", publishing: { frontMatter: { title: "Printed" }, margin: "wide" }, variables: [{ key: "a", value: "1" }], content: [p("a", "one"), p("b", "two"), p("c", "three")] })
const cases: { name: string; state: unknown; operations: { name: string; args: Record<string, unknown> }[] }[] = [
  { name: "insert after", state: base(), operations: [{ name: "insertNodes", args: { nodes: [p("x", "new")], afterId: "a" } }] },
  { name: "insert at end", state: base(), operations: [{ name: "insertNodes", args: { nodes: [p("x", "n"), p("y", "m")] } }] },
  { name: "insert duplicate id", state: base(), operations: [{ name: "insertNodes", args: { nodes: [p("a", "dup")] } }] },
  { name: "insert missing anchor", state: base(), operations: [{ name: "insertNodes", args: { nodes: [p("x", "n")], beforeId: "zzz" } }] },
  { name: "insert both anchors", state: base(), operations: [{ name: "insertNodes", args: { nodes: [p("x", "n")], beforeId: "a", afterId: "b" } }] },
  { name: "replace", state: base(), operations: [{ name: "replaceNode", args: { nodeId: "b", node: p("b", "TWO") } }] },
  { name: "replace wrong id", state: base(), operations: [{ name: "replaceNode", args: { nodeId: "b", node: p("q", "TWO") } }] },
  { name: "remove", state: base(), operations: [{ name: "removeNodes", args: { nodeIds: ["a", "c"] } }] },
  { name: "remove missing", state: base(), operations: [{ name: "removeNodes", args: { nodeIds: ["nope"] } }] },
  { name: "remove duplicate", state: base(), operations: [{ name: "removeNodes", args: { nodeIds: ["a", "a"] } }] },
  { name: "move before", state: base(), operations: [{ name: "moveNodes", args: { nodeIds: ["c"], beforeId: "a" } }] },
  { name: "move to end", state: base(), operations: [{ name: "moveNodes", args: { nodeIds: ["a", "b"] } }] },
  { name: "move onto itself", state: base(), operations: [{ name: "moveNodes", args: { nodeIds: ["a"], afterId: "a" } }] },
  { name: "set title syncs front matter", state: base(), operations: [{ name: "setTitle", args: { title: "New name" } }] },
  { name: "set publishing merges", state: base(), operations: [{ name: "setPublishing", args: { publishing: { pageNumbers: true, margin: null, headingNumbering: "1.1" } } }] },
  { name: "set publishing heading numbering off", state: { ...base(), publishing: { headingNumbering: "1" } }, operations: [{ name: "setPublishing", args: { publishing: { headingNumbering: "none" } } }] },
  { name: "front matter title renames placeholder", state: base(), operations: [{ name: "setPublishing", args: { publishing: { frontMatter: { title: "Fresh" } } } }] },
  { name: "set variables", state: base(), operations: [{ name: "setVariables", args: { variables: [{ key: "x", value: "y" }] } }] },
  { name: "set variables duplicate", state: base(), operations: [{ name: "setVariables", args: { variables: [{ key: "x", value: "y" }, { key: "x", value: "z" }] } }] },
  { name: "replace nested element", state: { ...base(), content: [{ id: "q", type: "blockquote", children: [p("in", "inner")] }, p("b", "two")] }, operations: [{ name: "replaceElement", args: { nodeId: "in", node: p("in", "INNER") } }] },
  { name: "replace element changing type", state: base(), operations: [{ name: "replaceElement", args: { nodeId: "a", node: { id: "a", type: "h1", children: [{ text: "x" }] } } }] },
  { name: "remove nested element", state: { ...base(), content: [{ id: "q", type: "blockquote", children: [p("in", "inner"), p("in2", "two")] }] }, operations: [{ name: "removeElements", args: { nodeIds: ["in"] } }] },
  { name: "remove structural element", state: { ...base(), content: [{ id: "t", type: "table", children: [{ id: "r", type: "tr", children: [{ id: "c", type: "td", children: [p("cp", "x")] }] }] }] }, operations: [{ name: "removeElements", args: { nodeIds: ["r"] } }] },
  { name: "remove element and descendant", state: { ...base(), content: [{ id: "q", type: "blockquote", children: [p("in", "inner")] }] }, operations: [{ name: "removeElements", args: { nodeIds: ["q", "in"] } }] },
  { name: "remove element missing", state: base(), operations: [{ name: "removeElements", args: { nodeIds: ["zz"] } }] },
  { name: "media caption string", state: base(), operations: [{ name: "insertNodes", args: { nodes: [{ id: "i", type: "img", url: "u", caption: " Hello ", children: [{ text: "" }] }] } }] },
  { name: "batch stops at failure", state: base(), operations: [{ name: "removeNodes", args: { nodeIds: ["a"] } }, { name: "removeNodes", args: { nodeIds: ["a"] } }] },
  { name: "unknown element type", state: base(), operations: [{ name: "insertNodes", args: { nodes: [{ id: "z", type: "nope", children: [] }] } }] },
  { name: "equation without tex", state: base(), operations: [{ name: "insertNodes", args: { nodes: [{ id: "e", type: "equation", children: [{ text: "" }] }] } }] },
]

const cell = (id: string, text: string) => ({ id, type: "td", children: [p(`${id}p`, text)] })
const row = (id: string, ...cells: unknown[]) => ({ id, type: "tr", children: cells })
const grid = () => ({ ...base(), content: [{ id: "t", type: "table", children: [row("r1", cell("c11", "a"), cell("c12", "b")), row("r2", cell("c21", "c"), cell("c22", "d"))] }, p("a", "one")] })
const merged = () => { const g = grid() as any; g.content[0].children[0].children[0].colSpan = 2; return g }
const rich = () => ({ ...base(), content: [{ id: "m", type: "p", children: [{ text: "Hello " }, { text: "bold", bold: true }, { text: " world 😀 end" }] }, { id: "i", type: "img", url: "https://x/y.png", children: [{ text: "" }] }, { id: "k", type: "callout", variant: "info", children: [p("kp", "x")] }] })
const more: typeof cases = [
  { name: "setText", state: rich(), operations: [{ name: "setText", args: { nodeId: "m", path: [0], text: "Bye " } }] },
  { name: "setText missing leaf", state: rich(), operations: [{ name: "setText", args: { nodeId: "m", path: [9], text: "x" } }] },
  { name: "setTextMarks sets and clears", state: rich(), operations: [{ name: "setTextMarks", args: { nodeId: "m", path: [1], marks: { bold: false, italic: true, color: "#f00" } } }] },
  { name: "setTextMarks unsupported", state: rich(), operations: [{ name: "setTextMarks", args: { nodeId: "m", path: [1], marks: { shiny: true } } }] },
  { name: "wrap text in link", state: rich(), operations: [{ name: "wrapTextInLink", args: { nodeId: "m", path: [2], start: 1, end: 6, linkId: "L", url: "https://example.com", target: "_blank" } }] },
  { name: "wrap text in link after emoji", state: rich(), operations: [{ name: "wrapTextInLink", args: { nodeId: "m", path: [2], start: 7, end: 9, linkId: "L", url: "mailto:a@b.c" } }] },
  { name: "wrap whole leaf", state: rich(), operations: [{ name: "wrapTextInLink", args: { nodeId: "m", path: [0], start: 0, end: 6, linkId: "L", url: "https://e.com" } }] },
  { name: "wrap unsafe url", state: rich(), operations: [{ name: "wrapTextInLink", args: { nodeId: "m", path: [0], start: 0, end: 2, linkId: "L", url: "javascript:alert(1)" } }] },
  { name: "wrap bad range", state: rich(), operations: [{ name: "wrapTextInLink", args: { nodeId: "m", path: [0], start: 3, end: 99, linkId: "L", url: "https://e.com" } }] },
  { name: "wrap then unwrap", state: rich(), operations: [{ name: "wrapTextInLink", args: { nodeId: "m", path: [0], start: 0, end: 3, linkId: "L", url: "https://e.com" } }, { name: "unwrapLink", args: { linkId: "L" } }] },
  { name: "unwrap missing", state: rich(), operations: [{ name: "unwrapLink", args: { linkId: "zz" } }] },
  { name: "set paragraph align", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "m", properties: { align: "center", indent: 2 } } }] },
  { name: "set bad align", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "m", properties: { align: "diagonal" } } }] },
  { name: "unset and set same", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "m", properties: { align: "left" }, unset: ["align"] } }] },
  { name: "image width and crop", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "i", properties: { width: "50%", alt: "A", crop: { x: 0, y: 0, width: 0.5, height: 0.5 } } } }] },
  { name: "image bad crop", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "i", properties: { crop: { x: 0.8, y: 0, width: 0.5, height: 0.5 } } } }] },
  { name: "image unsafe url", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "i", properties: { url: "data:text/html,x" } } }] },
  { name: "callout variant", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "k", properties: { variant: "warning", title: "Heads up" } } }] },
  { name: "callout bad variant", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "k", properties: { variant: "loud" } } }] },
  { name: "unknown property", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "m", properties: { flavour: 1 } } }] },
  { name: "nothing to set", state: rich(), operations: [{ name: "setElementProperties", args: { nodeId: "m" } }] },
  { name: "set cell content", state: grid(), operations: [{ name: "setTableCellContent", args: { tableId: "t", rowIndex: 1, cellIndex: 0, content: [p("n", "new")] } }] },
  { name: "set cell content missing", state: grid(), operations: [{ name: "setTableCellContent", args: { tableId: "t", rowIndex: 5, cellIndex: 0, content: [] } }] },
  { name: "insert row", state: grid(), operations: [{ name: "insertTableRow", args: { tableId: "t", index: 1, row: row("r3", cell("c31", "e"), cell("c32", "f")) } }] },
  { name: "insert row wrong width", state: grid(), operations: [{ name: "insertTableRow", args: { tableId: "t", index: 0, row: row("r3", cell("c31", "e")) } }] },
  { name: "insert row merged cells", state: merged(), operations: [{ name: "insertTableRow", args: { tableId: "t", index: 0, row: row("r3", cell("c31", "e"), cell("c32", "f")) } }] },
  { name: "remove row", state: grid(), operations: [{ name: "removeTableRow", args: { tableId: "t", rowId: "r1" } }] },
  { name: "remove row missing", state: grid(), operations: [{ name: "removeTableRow", args: { tableId: "t", rowId: "zz" } }] },
  { name: "insert column", state: grid(), operations: [{ name: "insertTableColumn", args: { tableId: "t", index: 1, cells: [cell("n1", "x"), cell("n2", "y")] } }] },
  { name: "insert column wrong count", state: grid(), operations: [{ name: "insertTableColumn", args: { tableId: "t", index: 1, cells: [cell("n1", "x")] } }] },
  { name: "remove column", state: grid(), operations: [{ name: "removeTableColumn", args: { tableId: "t", index: 0 } }] },
  { name: "remove column out of range", state: grid(), operations: [{ name: "removeTableColumn", args: { tableId: "t", index: 2 } }] },
  { name: "remove column merged", state: merged(), operations: [{ name: "removeTableColumn", args: { tableId: "t", index: 0 } }] },
]
cases.push(...more)
const out = []
for (const c of cases) {
  const result = applyNativeDocumentOperations(c.state as never, c.operations)
  out.push({ ...c, expected: result.success ? { ok: true, state: result.state, digest: await digest(result.state), canonical: canonicalJson(result.state) } : { ok: false, error: result.error, failedIndex: result.failedIndex ?? null } })
}
writeFileSync(new URL("goldens.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
console.log(`${out.length} cases`)
