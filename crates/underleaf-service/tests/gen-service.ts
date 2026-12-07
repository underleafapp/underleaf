// Records what the TypeScript operation service answers, on real files in a scratch folder:
//   bun crates/underleaf-service/tests/gen-service.ts
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createDocumentOperationService } from "../../../packages/application-core/src/services/operations"
import { LocalDocumentRepository } from "../../../packages/runtime-node/src/documents/local-repository"
import { documentChecker } from "../../../packages/runtime-node/src/check/document-checker"
import { markdownOperationExpander } from "../../../packages/runtime-node/src/markdown/codec"
import { fileDigest } from "../../../packages/runtime-node/src/files/io"

const stamp = "2026-01-01T00:00:00.000Z"
const t = (text: string, extra: Record<string, unknown> = {}) => ({ text, ...extra })
const p = (id: string, text: string) => ({ id, type: "p", children: [t(text)] })
const doc = (content: unknown[], publishing: Record<string, unknown> = {}) => ({ version: 2, schemaRevision: 2, id: "doc-1", title: "Test", content, variables: [], publishing, createdAt: stamp, updatedAt: stamp })

type Expect = "base" | "bogus" | { step: number } | { revisionOfStep: number } | { baseRevision: true }
interface Step { name: string; operationId: string; operations: Array<{ name: string; args: Record<string, unknown> }>; actor: "mcp" | "cli" | "website"; expected: Expect; reason?: string; target?: string; raw?: unknown }
interface Scenario { name: string; initial: unknown; steps: Step[] }

const base = [p("a", "Hello world"), p("b", "Second paragraph")]
const scenarios: Scenario[] = [
  { name: "markdown insert", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "insertMarkdown", args: { markdown: "## New section\n\nSome *text* with $x^2$.", afterId: "a" } }] },
  ] },
  { name: "no change", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "setTitle", args: { title: "Test" } }] },
  ] },
  { name: "title and publishing", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "cli", expected: "base", reason: "Rename", operations: [{ name: "setTitle", args: { title: "Renamed" } }, { name: "updatePublishing", args: { pageNumbers: true, theme: "report" } }] },
  ] },
  { name: "invalid operation", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "setTitle", args: { title: "Fine" } }, { name: "removeNodes", args: { nodeIds: ["nope"] } }] },
  ] },
  { name: "markdown failure", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "replaceText", args: { find: "absent text", replace: "x" } }] },
  ] },
  { name: "unknown target", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", target: "missing.underleaf", operations: [{ name: "setTitle", args: { title: "x" } }] },
  ] },
  { name: "bad envelope", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", raw: { apiVersion: 1, operationId: "x", target: { kind: "local", path: "t.underleaf" }, expectedRevision: { fileDigest: "d" }, operations: [] } },
    { name: "s1", operationId: "op-2", actor: "mcp", expected: "base", raw: { apiVersion: 2 } },
    { name: "s2", operationId: "op-3", actor: "mcp", expected: "base", raw: { apiVersion: 1, operationId: "x", target: { kind: "local", path: "t.underleaf" }, expectedRevision: { fileDigest: "d", revision: "r" }, operations: [{ name: "setTitle", args: {} }] } },
    { name: "s3", operationId: "op-4", actor: "mcp", expected: "base", raw: "nope" },
  ] },
  { name: "replay and reuse", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "setTitle", args: { title: "One" } }] },
    { name: "s1", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "setTitle", args: { title: "One" } }] },
    { name: "s2", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "setTitle", args: { title: "Other" } }] },
  ] },
  { name: "stale without history", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "bogus", operations: [{ name: "setTitle", args: { title: "x" } }] },
  ] },
  { name: "revision form", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "setTitle", args: { title: "One" } }] },
    { name: "s1", operationId: "op-2", actor: "mcp", expected: { revisionOfStep: 0 }, operations: [{ name: "setTitle", args: { title: "Two" } }] },
  ] },
  { name: "rebase on a disjoint edit", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "replaceNode", args: { nodeId: "a", node: p("a", "Hello there") } }] },
    { name: "s1", operationId: "op-2", actor: "mcp", expected: { baseRevision: true }, operations: [{ name: "replaceNode", args: { nodeId: "b", node: p("b", "Second edited") } }] },
  ] },
  { name: "rebase conflict", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "replaceNode", args: { nodeId: "a", node: p("a", "Hello there") } }] },
    { name: "s1", operationId: "op-2", actor: "mcp", expected: { baseRevision: true }, operations: [{ name: "replaceNode", args: { nodeId: "a", node: p("a", "Hello mine") } }] },
  ] },
  { name: "agent design policy", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "insertNodes", args: { nodes: [{ id: "c", type: "p", fontSize: 30, children: [t("Colored", { color: "red", bold: true })] }, { id: "d", type: "p", children: [t("")] }, { id: "e", type: "p", children: [t("")] }] } }] },
    { name: "s1", operationId: "op-2", actor: "website", expected: { revisionOfStep: 0 }, operations: [{ name: "insertNodes", args: { nodes: [{ id: "f", type: "p", children: [t("Colored", { color: "red" })] }] } }] },
  ] },
  { name: "bibtex and check", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "importBibtex", args: { bibtex: "@book{k1, title={One}, author={Doe, J.}, year=2020, isbn={1}}" } }, { name: "insertMarkdown", args: { markdown: "See [@k1] and [@zzz]." } }] },
  ] },
  { name: "front matter and heading skip", initial: doc(base), steps: [
    { name: "s0", operationId: "op-1", actor: "mcp", expected: "base", operations: [{ name: "insertMarkdown", args: { markdown: "---\ntitle: Hello\nauthor:\n  - name: Ada\n---\n\n# One\n\n### Three" } }] },
  ] },
]

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize)
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (key === "fileDigest" || key === "expectedRevision" || key === "traceId") continue
      out[key] = normalize(entry)
    }
    return out
  }
  return value
}

const results: unknown[] = []
for (const scenario of scenarios) {
  const root = mkdtempSync(path.join(tmpdir(), "ul-service-"))
  const file = path.join(root, "t.underleaf")
  const initialBytes = Buffer.from(`${JSON.stringify(scenario.initial, null, 2)}\n`)
  writeFileSync(file, initialBytes)
  const repository = new LocalDocumentRepository(root)
  const service = createDocumentOperationService({ repository, expandOperations: markdownOperationExpander, checkDocument: documentChecker, now: () => "2026-02-02T00:00:00.000Z" })
  const baseDigest = fileDigest(initialBytes)
  const outputs: Array<{ fileDigest?: string; revision?: string }> = []
  const answered: unknown[] = []
  for (const step of scenario.steps) {
    const expectedRevision = step.expected === "base" ? { fileDigest: baseDigest }
      : step.expected === "bogus" ? { fileDigest: "0".repeat(64) }
      : "step" in step.expected ? { fileDigest: outputs[step.expected.step]!.fileDigest }
      : "revisionOfStep" in step.expected ? { revision: outputs[step.expected.revisionOfStep]!.revision }
      : { fileDigest: baseDigest }
    const envelope = step.raw !== undefined ? step.raw : { apiVersion: 1, operationId: step.operationId, target: { kind: "local", path: step.target ?? "t.underleaf" }, expectedRevision, operations: step.operations, ...(step.reason ? { reason: step.reason } : {}) }
    const result = await service.apply(envelope, { source: step.actor }) as { ok: boolean; fileDigest?: string; revision?: string }
    outputs.push(result.ok ? { fileDigest: result.fileDigest, revision: result.revision } : {})
    answered.push(normalize(result))
  }
  results.push({ ...scenario, results: answered })
  rmSync(root, { recursive: true, force: true })
}
writeFileSync(new URL("./service.json", import.meta.url), JSON.stringify(results, null, 1))
console.log(results.length, "scenarios")
