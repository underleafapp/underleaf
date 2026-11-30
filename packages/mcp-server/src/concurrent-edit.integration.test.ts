import { describe, expect, it } from "vitest"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { createNodeRuntime } from "@underleaf/runtime-node/runtime"
import { registerUnderleafTools } from "./tools/index"

type Json = Record<string, unknown>

/**
 * An agent edits from the revision its last write returned while the person keeps editing the
 * same file. Its batch lands only when it touches none of their changes; otherwise nothing is
 * written and it is told which blocks conflict. Each write reports exactly what it changed.
 */
describe("agent edits while the person edits", () => {
  it("merges disjoint edits, refuses overlapping ones, and reports every change", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-mcp-concurrent-"))
    const server = new McpServer({ name: "concurrent", version: "1.0.0" })
    const client = new Client({ name: "concurrent-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const runtime = await createNodeRuntime({ projectRoot, stateDirectory: path.join(projectRoot, "state"), source: "mcp" })
    registerUnderleafTools(server, runtime, projectRoot)
    const call = async (name: string, args: Json) => {
      const result = await client.callTool({ name, arguments: args })
      return result.structuredContent as Json
    }
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const created = await call("underleaf_document", {
        action: "create", scope: { kind: "local", rootPath: projectRoot }, fileName: "report",
        markdown: "---\ntitle: Report\nsubtitle: Q3 2026\n---\n\n# Summary {#sec-sum}\n\nRecovery fell from 48 to 31 minutes. {#p-sum}\n\nWe shipped two releases. {#p-ship}",
      })
      expect(created.ok).toBe(true)
      const target = { kind: "local", path: path.join(projectRoot, "report.underleaf") }
      const agentRevision = created.expectedRevision
      // The editor holds the full digest; the agent holds the short one its results return.
      const full = async () => ({ fileDigest: ((await runtime.documents.read({ target: target as never, offset: 0, limit: 1, maxBytes: 250_000, format: "json" })) as { fileDigest: string }).fileDigest })
      const agentFull = await full()

      // The person edits another paragraph in the editor.
      const person = await runtime.operations.apply({
        apiVersion: 1, operationId: "person-1", target, expectedRevision: agentFull,
        operations: [{ name: "replaceText", args: { find: "two releases", replace: "three releases" } }],
      }, { source: "cli" })
      expect(person.ok, JSON.stringify(person)).toBe(true)

      // The agent edits from its own (now stale) revision without reading: disjoint, so it lands.
      const merged = await call("underleaf_apply", {
        action: "operations", target, expectedRevision: agentRevision,
        operations: [
          { name: "replaceText", args: { find: "31 minutes", replace: "29 minutes" } },
          { name: "replaceText", args: { find: "subtitle: Q3 2026", replace: "subtitle: Q3 2026 (final)" } },
        ],
      })
      expect(merged.ok, JSON.stringify(merged)).toBe(true)
      expect((merged.diagnostics as Json[]).map((item) => item.code)).toContain("revision-merged")
      const edited = merged.edited as { blocks: Array<{ id: string; before?: string; after?: string }>; frontMatter?: { before: string; after: string } }
      expect(edited.blocks).toEqual([{ id: "p-sum", before: expect.stringContaining("31 minutes"), after: expect.stringContaining("29 minutes") }])
      expect(edited.frontMatter?.after).toContain("subtitle: Q3 2026 (final)")
      const stored = await readFile(target.path, "utf8")
      expect(stored).toContain("three releases")
      expect(stored).toContain("29 minutes")

      // The person edits the paragraph the agent is about to change: refused, nothing written.
      const latest = merged.expectedRevision
      const again = await runtime.operations.apply({
        apiVersion: 1, operationId: "person-2", target, expectedRevision: await full(),
        operations: [{ name: "replaceText", args: { find: "three releases", replace: "four releases" } }],
      }, { source: "cli" })
      expect(again.ok).toBe(true)
      const before = await readFile(target.path, "utf8")
      const refused = await call("underleaf_apply", {
        action: "operations", target, expectedRevision: latest,
        operations: [{ name: "replaceText", args: { find: "We shipped", replace: "The team shipped" } }],
      })
      expect(refused).toMatchObject({ ok: false, error: { code: "STALE_REVISION", details: { conflictingBlocks: ["p-ship"] } } })
      expect(await readFile(target.path, "utf8")).toBe(before)

      // Without a revision the write is refused outright.
      const before2 = await readFile(target.path, "utf8")
      const missing = await client.callTool({ name: "underleaf_apply", arguments: { action: "operations", target, operations: [{ name: "replaceText", args: { find: "four", replace: "five" } }] } })
      expect(JSON.stringify(missing.content)).toContain("expectedRevision")
      expect(await readFile(target.path, "utf8")).toBe(before2)
    } finally {
      await client.close().catch(() => undefined)
      await runtime.close().catch(() => undefined)
      await rm(projectRoot, { recursive: true, force: true })
    }
  }, 60_000)
})

describe("revisions as agents copy them", () => {
  it("resolves the short revision a result returns, a bare digest string, and refuses a corrupted one", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-mcp-revision-"))
    const server = new McpServer({ name: "revision", version: "1.0.0" })
    const client = new Client({ name: "revision-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const runtime = await createNodeRuntime({ projectRoot, stateDirectory: path.join(projectRoot, "state"), source: "mcp" })
    registerUnderleafTools(server, runtime, projectRoot)
    const call = async (args: Json) => (await client.callTool({ name: "underleaf_apply", arguments: { action: "operations", ...args } })).structuredContent as Json
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const created = (await client.callTool({ name: "underleaf_document", arguments: { action: "create", scope: { kind: "local", rootPath: projectRoot }, fileName: "note", markdown: "One. {#p-1}\n\nTwo. {#p-2}" } })).structuredContent as Json
      const short = (created.expectedRevision as { fileDigest: string }).fileDigest
      expect(short).toMatch(/^[0-9a-f]{16}$/)
      const target = { kind: "local", path: path.join(projectRoot, "note.underleaf") }
      const first = await call({ target, expectedRevision: { fileDigest: short }, operations: [{ name: "replaceText", args: { find: "One.", replace: "First." } }] })
      expect(first.ok, JSON.stringify(first)).toBe(true)
      const asString = await call({ target, expectedRevision: (first.expectedRevision as { fileDigest: string }).fileDigest, operations: [{ name: "replaceText", args: { find: "Two.", replace: "Second." } }] })
      expect(asString.ok, JSON.stringify(asString)).toBe(true)
      const before = await readFile(target.path, "utf8")
      const corrupted = await call({ target, expectedRevision: { fileDigest: "0123456789abcdef" }, operations: [{ name: "replaceText", args: { find: "Second.", replace: "x" } }] })
      expect(corrupted).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } })
      expect(await readFile(target.path, "utf8")).toBe(before)
    } finally {
      await client.close().catch(() => undefined)
      await runtime.close().catch(() => undefined)
      await rm(projectRoot, { recursive: true, force: true })
    }
  }, 60_000)
})
