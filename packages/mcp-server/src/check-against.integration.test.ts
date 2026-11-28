import { describe, expect, it } from "vitest"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { createNodeRuntime } from "@underleaf/runtime-node/runtime"
import { registerUnderleafTools } from "./tools/index"

describe("MCP format spec check", () => {
  it("lists built-in specs and checks a document against a spec object without rendering", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-mcp-against-"))
    const server = new McpServer({ name: "underleaf-against", version: "1.0.0" })
    const client = new Client({ name: "underleaf-against-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const runtime = await createNodeRuntime({ projectRoot, stateDirectory: path.join(projectRoot, "state"), source: "mcp" })
    registerUnderleafTools(server, runtime, projectRoot)
    try {
      const file = path.join(projectRoot, "paper.underleaf")
      await writeFile(file, JSON.stringify({
        version: 2, schemaRevision: 2, id: "document-1", title: "Check",
        content: [{ id: "p1", type: "p", children: [{ text: "Hello" }] }],
        publishing: { columns: 1 }, variables: [], createdAt: "2026-11-15T00:00:00.000Z", updatedAt: "2026-11-15T00:00:00.000Z",
      }), "utf8")
      await server.connect(serverTransport)
      await client.connect(clientTransport)

      const specs = await client.callTool({ name: "underleaf_read", arguments: { action: "format_specs" } })
      expect(JSON.stringify(specs.structuredContent ?? specs.content)).toContain("generic-thesis")

      const target = { kind: "local", path: file }
      const spec = { id: "mine", name: "Mine", page: { columns: 2 }, length: { maxPages: 3 } }
      const result = await client.callTool({ name: "underleaf_read", arguments: { action: "document_check_against", target, spec, measure: false } })
      expect(result.isError, JSON.stringify(result.content)).not.toBe(true)
      const report = result.structuredContent as { clean: boolean; complete: boolean; skipped: string[]; diagnostics: { code: string }[] }
      expect(report.clean).toBe(false)
      expect(report.complete).toBe(false)
      expect(report.skipped).toEqual(["length.maxPages"])
      expect(report.diagnostics.map((item) => item.code)).toEqual(["format-page-columns", "format-rule-skipped"])

      const unknown = await client.callTool({ name: "underleaf_read", arguments: { action: "document_check_against", target, spec: "nope", measure: false } })
      expect(unknown.isError).toBe(true)
    } finally {
      await client.close()
      await server.close()
      await runtime.close()
      await rm(projectRoot, { recursive: true, force: true })
    }
  }, 60_000)
})
