// bun crates/underleaf-document/tests/gen-references.ts
import { writeFileSync } from "node:fs"
import { referenceIssues } from "../../../packages/document-core/src/references"
const e = [{ text: "" }]
const bib = (keys: string[], id = "bib") => ({ id, type: "bibliography", children: e, entries: keys.map((key) => ({ key, type: "book", title: `T ${key}` })) })
const cite = (id: string, keys: string[]) => ({ id, type: "p", children: [{ text: "see " }, { type: "cite", keys, children: e }] })
const ref = (id: string, target: string) => ({ id, type: "p", children: [{ type: "ref", target, children: e }] })
const h = (id: string) => ({ id, type: "h2", children: [{ text: "Intro" }] })
const cases: unknown[][] = [
  [],
  [cite("c1", ["a"]), bib(["a"])],
  [cite("c1", ["a"])],
  [cite("c1", ["zz"]), bib(["a"])],
  [cite("c1", ["zz", "yy"]), bib(["a"])],
  [h("sec"), cite("c1", ["sec"]), bib(["a"])],
  [bib(["a", "b", "c"])],
  [cite("c1", ["a"]), bib(["a", ...Array.from({ length: 14 }, (_, i) => `k${i}`)])],
  [bib(["a"]), bib(["b"], "bib2")],
  [h("sec"), ref("r1", "sec")],
  [ref("r1", "missing")],
  [ref("r1", "")],
  [{ id: "tm", type: "theorem", kind: "proof", children: e }, ref("r1", "tm")],
  [{ id: "tm", type: "theorem", kind: "lemma", children: e }, ref("r1", "tm")],
  [{ id: "pp", type: "p", children: e }, ref("r1", "pp")],
  [{ id: "tbl", type: "table", children: [] }, { id: "im", type: "img", url: "x", children: e }, ref("r1", "tbl"), ref("r2", "im")],
  [{ id: "bad", type: "bibliography", children: e, entries: [{ key: "bad key", type: "book", title: "T" }] }, cite("c1", ["a"])],
]
const out = cases.map((content) => ({ content, issues: referenceIssues(content) }))
writeFileSync(new URL("references.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`)
console.log(out.length)
