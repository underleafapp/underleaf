// Records what the TypeScript bounded reader answers: bun crates/underleaf-service/tests/gen-read.ts
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createBoundedDocumentReader } from "../../../packages/application-core/src/services/read"
import { LocalDocumentRepository } from "../../../packages/runtime-node/src/documents/local-repository"
import { compactReadRenderer } from "../../../packages/runtime-node/src/markdown/codec"

const stamp = "2026-01-01T00:00:00.000Z"
const p = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })
const many = Array.from({ length: 7 }, (_, i) => p(`n${i}`, `Paragraph number ${i} ${"lorem ipsum ".repeat(20)}`))
const withList = [
  { id: "h", type: "h1", children: [{ text: "Title" }] },
  p("a", "Intro with **marks**"),
  { id: "l1", type: "p", listStyleType: "disc", indent: 1, children: [{ text: "one" }] },
  { id: "l2", type: "p", listStyleType: "disc", indent: 1, children: [{ text: "two" }] },
  { id: "eq", type: "equation", texExpression: "x^2", children: [{ text: "" }] },
]
const doc = (content: unknown[], publishing: Record<string, unknown> = {}) => ({ version: 2, schemaRevision: 2, id: "doc-1", title: "Test", content, variables: [{ key: "k", value: "v" }], publishing, createdAt: stamp, updatedAt: stamp })
const logo = `data:image/png;base64,${"A".repeat(5000)}`
const target = { kind: "local", path: "t.underleaf" }

const cases: Array<{ name: string; doc: unknown; request: unknown }> = [
  { name: "json default", doc: doc(many), request: { target } },
  { name: "json paged", doc: doc(many), request: { target, offset: 2, limit: 3 } },
  { name: "json tiny budget", doc: doc(many), request: { target, maxBytes: 1700 } },
  { name: "json impossible budget", doc: doc(many), request: { target, maxBytes: 1024 } },
  { name: "compact", doc: doc(withList), request: { target, format: "compact" } },
  { name: "compact paged with logo", doc: doc(withList, { coverPage: { logo } }), request: { target, format: "compact", offset: 1, limit: 2 } },
  { name: "json keeps logo", doc: doc(withList, { coverPage: { logo } }), request: { target, maxBytes: 2_000_000 } },
  { name: "stale revision", doc: doc(many), request: { target, expectedRevision: "sha256:nope" } },
  { name: "missing", doc: doc(many), request: { target: { kind: "local", path: "gone.underleaf" } } },
  { name: "bad limit", doc: doc(many), request: { target, limit: 1000 } },
  { name: "offset past end", doc: doc(many), request: { target, offset: 50 } },
]

const results: unknown[] = []
for (const c of cases) {
  const root = mkdtempSync(path.join(tmpdir(), "ul-read-"))
  writeFileSync(path.join(root, "t.underleaf"), `${JSON.stringify(c.doc, null, 2)}\n`)
  const reader = createBoundedDocumentReader(new LocalDocumentRepository(root), { compact: compactReadRenderer })
  let answer: unknown
  try { answer = { ok: true, result: await reader.read(c.request) } } catch (e) { answer = { ok: false, code: (e as { code?: string }).code, message: (e as Error).message } }
  const strip = (v: unknown): unknown => Array.isArray(v) ? v.map(strip) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "fileDigest").map(([k, x]) => [k, strip(x)])) : v
  results.push({ ...c, answer: strip(answer) })
  rmSync(root, { recursive: true, force: true })
}
writeFileSync(new URL("./read.json", import.meta.url), JSON.stringify(results, null, 1))
console.log(results.length, "cases")
