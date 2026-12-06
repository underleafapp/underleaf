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
const out = []
for (const c of cases) {
  const result = applyNativeDocumentOperations(c.state as never, c.operations)
  out.push({ ...c, expected: result.success ? { ok: true, state: result.state, digest: await digest(result.state), canonical: canonicalJson(result.state) } : { ok: false, error: result.error, failedIndex: result.failedIndex ?? null } })
}
writeFileSync(new URL("goldens.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
console.log(`${out.length} cases`)
