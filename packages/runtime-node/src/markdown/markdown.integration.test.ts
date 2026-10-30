import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type { BoundedDocumentReadResult } from "@underleaf/contracts/agent/results"
import { samplePaper } from "@underleaf/document-export/underleaf-md-sample.test-data"
import { canonicalBlock } from "@underleaf/document-export/underleaf-md-compare"
import { createNodeRuntime, type NodeRuntime } from "../runtime"

let root: string
let runtime: NodeRuntime | undefined
const target = { kind: "local" as const, path: "paper.underleaf" }

async function writeDocument(content: unknown[]) {
  const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({ version: 2, schemaRevision: 2, id: "paper", title: "Scaling Residual Attention Networks", content, publishing: { margin: "normal" }, variables: [], createdAt: "2026-10-11", updatedAt: "2026-10-11" })
  await writeFile(path.join(root, "paper.underleaf"), JSON.stringify(document))
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "underleaf-markdown-"))
  runtime = await createNodeRuntime({ projectRoot: root, stateDirectory: path.join(root, "state") })
})
afterEach(async () => { await runtime?.close(); runtime = undefined; await rm(root, { recursive: true, force: true }) })

async function readAll(format: "json" | "compact", limit = 100) {
  return await runtime!.documents.read({ target, offset: 0, limit, maxBytes: 2_000_000, format }) as BoundedDocumentReadResult
}

describe("compact reads and Markdown writes through the Node runtime", () => {
  it("measures the sample paper: compact reads are at least 3x smaller than the JSON read the CLI prints", async () => {
    await writeDocument(samplePaper())
    const json = await readAll("json")
    const compact = await readAll("compact")
    expect(compact).toMatchObject({ format: "compact", content: [], returned: json.returned, total: json.total, revision: json.revision, fileDigest: json.fileDigest, truncated: false })

    const { markdown, content: _content, ...metadata } = compact
    const mcpJson = JSON.stringify(json).length
    const mcpCompact = JSON.stringify(metadata).length + (markdown ?? "").length
    const cliJson = JSON.stringify(json, null, 2).length
    const cliCompact = JSON.stringify(metadata, null, 2).length + 2 + (markdown ?? "").length
    console.log(`sample paper (${json.total} blocks): JSON read ${mcpJson} chars (${cliJson} pretty) vs compact ${mcpCompact} chars (${cliCompact} with pretty metadata) => ${(mcpJson / mcpCompact).toFixed(2)}x MCP, ${(cliJson / cliCompact).toFixed(2)}x CLI`)
    // `underleaf document read` prints indented JSON by default; MCP returns it minified. Prose and
    // BibTeX are as long in Markdown as in JSON, so the minified ratio is lower than the indented one.
    expect(cliJson / cliCompact).toBeGreaterThanOrEqual(3)
    expect(mcpJson / mcpCompact).toBeGreaterThanOrEqual(2.3)
  })

  it("paginates compact reads by blocks with the same revision and digest semantics", async () => {
    await writeDocument(samplePaper())
    const first = await runtime!.documents.read({ target, offset: 0, limit: 5, format: "compact" }) as BoundedDocumentReadResult
    expect(first).toMatchObject({ returned: 5, truncated: true, nextOffset: 5 })
    const second = await runtime!.documents.read({ target, offset: 5, limit: 5, format: "compact", expectedRevision: first.revision }) as BoundedDocumentReadResult
    expect(second).toMatchObject({ offset: 5, returned: 5, revision: first.revision, fileDigest: first.fileDigest })
    expect(first.markdown).toContain("{#title}")
    expect(first.markdown).not.toBe(second.markdown)
  })

  it("round-trips the whole paper through a compact read and replaceWithMarkdown", async () => {
    const original = samplePaper() as Array<{ id: string }>
    await writeDocument(original)
    const compact = await readAll("compact")
    const result = await runtime!.operations.apply({
      apiVersion: 1, operationId: "rewrite-all", target,
      expectedRevision: { fileDigest: compact.fileDigest! },
      operations: [{ name: "replaceWithMarkdown", args: { nodeIds: original.map((node) => node.id), markdown: compact.markdown! } }],
    }, runtime!.actor)
    expect(result).toMatchObject({ ok: true })
    const after = await readAll("json")
    expect(after.content).toHaveLength(original.length)
    after.content.forEach((node, index) => {
      expect((node as { id: string }).id).toBe(original[index]!.id)
      expect(canonicalBlock(node)).toBe(canonicalBlock(original[index]))
    })
  })

  it("inserts Markdown idempotently and reports codec and reference diagnostics on the new blocks", async () => {
    await writeDocument([{ id: "intro", type: "p", children: [{ text: "Intro" }] }])
    const read = await readAll("json")
    const request = {
      apiVersion: 1 as const, operationId: "insert-md-1", target,
      expectedRevision: { fileDigest: read.fileDigest! },
      operations: [{ name: "insertMarkdown", args: { afterId: "intro", markdown: "## Findings {#sec-find}\n\nSee @missing-node and [@nobody] and @sec-find.\n\n```underleaf\n{oops\n```" } }],
    }
    const first = await runtime!.operations.apply(request, runtime!.actor)
    expect(first).toMatchObject({ ok: true, applied: true, changes: { inserted: expect.arrayContaining(["sec-find"]) } })
    const codes = (first as { diagnostics: Array<{ code: string; path?: string[] }> }).diagnostics
    expect(codes.map((item) => item.code)).toEqual(expect.arrayContaining(["markdown-fence-invalid", "citation-without-bibliography"]))
    expect(codes.every((item) => item.path?.length === 1)).toBe(true)

    const generated = (await readAll("json")).content.map((node) => (node as { id: string }).id)
    expect(generated.slice(0, 2)).toEqual(["intro", "sec-find"])
    expect(generated.slice(2).every((id) => /^md-[0-9a-f]{8}-\d+$/.test(id))).toBe(true)

    expect(await runtime!.operations.apply(request, runtime!.actor)).toEqual(first)
    expect((await readAll("json")).content).toHaveLength(generated.length)
    const reused = await runtime!.operations.apply({ ...request, operations: [{ name: "insertMarkdown", args: { markdown: "Different" } }] }, runtime!.actor)
    expect(reused).toMatchObject({ ok: false, error: { code: "OPERATION_ID_REUSED" } })
  })

  it("rejects an {#id} that collides with an existing node", async () => {
    await writeDocument([{ id: "intro", type: "p", children: [{ text: "Intro" }] }])
    const read = await readAll("json")
    const result = await runtime!.operations.apply({
      apiVersion: 1, operationId: "collide", target, expectedRevision: { fileDigest: read.fileDigest! },
      operations: [{ name: "insertMarkdown", args: { markdown: "Again {#intro}" } }],
    }, runtime!.actor)
    expect(result).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", message: expect.stringContaining("{#intro}"), details: { operationIndex: 0 } } })
  })
  it("pages a 3,000-block document in compact form without splitting a block, in bounded time", async () => {
    // The V2 limit is 10,000 nodes in all, so 3,000 top-level blocks are mostly headings and short paragraphs.
    const content: unknown[] = Array.from({ length: 3_000 }, (_unused, index) => index % 3 === 0
      ? { id: `h-${index}`, type: "h2", children: [{ text: `Section ${index}` }] }
      : index % 3 === 1
        ? { id: `p-${index}`, type: "p", children: [{ text: `Plain prose in block ${index}, with $x$-free text.` }] }
        : { id: `c-${index}`, type: "p", children: [{ text: "As shown by " }, { type: "cite", keys: ["key"], children: [{ text: "" }] }, { text: "." }] })
    await writeDocument(content)
    const started = performance.now()
    const first = await runtime!.documents.read({ target, offset: 0, limit: 100, maxBytes: 2_000_000, format: "compact" }) as BoundedDocumentReadResult
    const pageMs = performance.now() - started
    const middle = await runtime!.documents.read({ target, offset: 1_500, limit: 100, maxBytes: 2_000_000, format: "compact", expectedRevision: first.revision }) as BoundedDocumentReadResult
    expect(first).toMatchObject({ returned: 100, total: 3_000, truncated: true, nextOffset: 100 })
    expect(middle).toMatchObject({ offset: 1_500, returned: 100, revision: first.revision, fileDigest: first.fileDigest })
    // Every block of a page carries its own top-level ID exactly once, so no block is split across pages.
    const idsOf = (page: BoundedDocumentReadResult) => [...(page.markdown ?? "").matchAll(/\{#([^\s{}]+)\}/g)].map((match) => match[1]!)
    const blockIds = content.slice(1_500, 1_600).map((node) => (node as { id: string }).id)
    expect(idsOf(middle).filter((id) => blockIds.includes(id))).toEqual(blockIds)
    console.log(`compact page of 100 blocks from a 3,000-block document: ${pageMs.toFixed(0)} ms`)
    expect(pageMs).toBeLessThan(5_000)
  })
})
