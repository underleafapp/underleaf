import { describe, expect, it, vi } from "vitest"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import { ApplicationServiceError } from "@underleaf/application-core/errors"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { createNodeRuntime } from "@underleaf/runtime-node/runtime"
import { registerUnderleafTools } from "./tools/index"

describe("Underleaf MCP server protocol integration", () => {
  it("returns compact reads as metadata JSON plus an unescaped Markdown block", async () => {
    const server = new McpServer({ name: "underleaf-compact", version: "1.0.0" })
    const client = new Client({ name: "underleaf-compact-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const read = vi.fn(async (request: unknown) => ({
      apiVersion: AGENT_API_VERSION, target: { kind: "local", path: "/p/a.underleaf" }, documentId: "d", revision: "sha256:r", fileDigest: "digest",
      title: "T", publishing: {}, variables: [], content: [], format: (request as { format: string }).format, markdown: "# Title {#t}\n\nA \\frac{1}{2} \"quote\" {#p}",
      offset: 0, returned: 2, total: 2, truncated: false,
    }))
    const runtime = { actor: { source: "internal" }, documents: { read } } as unknown as UnderleafAgentRuntime
    registerUnderleafTools(server, runtime, process.cwd())
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const result = await client.callTool({ name: "underleaf_read", arguments: { action: "document_read", target: { kind: "local", path: "/p/a.underleaf" }, format: "compact" } })
      expect(read).toHaveBeenCalledWith(expect.objectContaining({ format: "compact" }), expect.anything())
      const blocks = result.content as Array<{ type: string; text: string }>
      expect(blocks).toHaveLength(2)
      expect(JSON.parse(blocks[0]!.text)).toMatchObject({ format: "compact", revision: "sha256:r", fileDigest: "digest", returned: 2 })
      expect(JSON.parse(blocks[0]!.text)).not.toHaveProperty("markdown")
      expect(blocks[1]!.text).toBe('# Title {#t}\n\nA \\frac{1}{2} "quote" {#p}')
      expect(result.structuredContent).toMatchObject({ format: "compact", revision: "sha256:r" })
      expect(result.structuredContent).not.toHaveProperty("markdown")
      await client.callTool({ name: "underleaf_read", arguments: { action: "document_read", target: { kind: "local", path: "/p/a.underleaf" } } })
      expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ format: "json" }), expect.anything())
    } finally {
      await client.close()
      await server.close()
    }
  })

  it("document_check returns block-scoped diagnostics from a real local document without writing", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-mcp-check-"))
    const server = new McpServer({ name: "underleaf-check", version: "1.0.0" })
    const client = new Client({ name: "underleaf-check-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const runtime = await createNodeRuntime({ projectRoot, stateDirectory: path.join(projectRoot, "state"), source: "mcp" })
    registerUnderleafTools(server, runtime, projectRoot)
    try {
      const file = path.join(projectRoot, "paper.underleaf")
      const raw = JSON.stringify({
        version: 2, schemaRevision: 2, id: "document-1", title: "Check",
        content: [
          { id: "intro", type: "p", children: [{ text: "See " }, { type: "ref", target: "missing", children: [{ text: "" }] }] },
          { id: "bad-eq", type: "equation", texExpression: "\\foobar{x}", children: [{ text: "" }] },
          { id: "note", type: "callout", children: [{ id: "note-p", type: "p", children: [{ text: "Aside" }] }] },
        ],
        publishing: {}, variables: [], createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z",
      })
      await writeFile(file, raw, "utf8")
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const result = await client.callTool({ name: "underleaf_read", arguments: { action: "document_check", target: { kind: "local", path: file } } })
      expect(result.isError).not.toBe(true)
      const { diagnostics } = result.structuredContent as { diagnostics: Array<{ code: string; path?: string[] }> }
      expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path])).toEqual([
        ["reference-unresolved", ["intro"]],
        ["equation-unconvertible", ["bad-eq"]],
        ["academic-avoid", ["note"]],
      ])
      const { readFile } = await import("node:fs/promises")
      expect(await readFile(file, "utf8")).toBe(raw)
    } finally {
      await client.close()
      await server.close()
      await runtime.close()
      await rm(projectRoot, { recursive: true, force: true })
    }
  }, 30_000)

  it("registers domain tools and dispatches a validated operation through the official SDK", async () => {
    const server = new McpServer({ name: "underleaf-test", version: "1.0.0" })
    const client = new Client({ name: "underleaf-test-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const apply = vi.fn(async (envelope: unknown) => {
      const request = envelope as { operationId: string; target: { kind: "local"; path: string } }
      return {
        apiVersion: AGENT_API_VERSION,
        ok: true,
        operationId: request.operationId,
        target: request.target,
        applied: true,
        persisted: true,
        writeKnown: true,
        revision: "sha256:next",
        changes: { inserted: [], updated: ["paragraph-1"], removed: [] },
        diagnostics: [],
        bytes: new Uint8Array([1, 2, 3]),
        accessToken: "must-not-leak",
      }
    })
    const startRender = vi.fn(async (request: unknown) => ({ jobId: "render-job-1", status: "queued", request }))
    const runtime = {
      actor: { source: "internal" },
      discovery: {
        capabilities: () => ({ apiVersion: AGENT_API_VERSION, document: { format: "UnderleafDocument", version: 2, schemaRevision: 2, maxNodes: 10_000, maxDepth: 100 }, operations: [], limits: { maxBatchOperations: 100, maxReadBytes: 2_000_000, maxReadItems: 100 } }),
        operation: () => null,
        nodeSchema: () => null,
        fonts: async () => [],
        presets: async () => [],
        formats: async () => [],
      },
      operations: { apply, receipt: async () => null },
      render: { start: startRender },
    } as unknown as UnderleafAgentRuntime

    registerUnderleafTools(server, runtime, process.cwd())
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const tools = await client.listTools()
      const toolNames = new Set(tools.tools.map((tool) => tool.name))
      expect([...toolNames].sort()).toEqual([
        "underleaf_apply", "underleaf_artifact", "underleaf_asset", "underleaf_auth", "underleaf_copy", "underleaf_document",
        "underleaf_history", "underleaf_import", "underleaf_job", "underleaf_read", "underleaf_render", "underleaf_template",
      ])
      for (const tool of tools.tools) {
        expect(tool.annotations).toMatchObject({ readOnlyHint: expect.any(Boolean), destructiveHint: expect.any(Boolean), openWorldHint: expect.any(Boolean) })
        if (tool.annotations?.readOnlyHint) expect(tool.annotations.destructiveHint).toBe(false)
      }
      expect(tools.tools.find(tool => tool.name === "underleaf_read")?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
      // Every read-only action lives in underleaf_read, so no other tool may advertise one.
      const readActions = (tools.tools.find(tool => tool.name === "underleaf_read")?.inputSchema.properties?.action as { enum: string[] }).enum
      expect(readActions).toEqual(expect.arrayContaining(["capabilities", "document_read", "document_list", "history_diff", "job_wait", "receipt", "auth_status"]))
      expect(tools.tools.find(tool => tool.name === "underleaf_apply")?.annotations?.destructiveHint).toBe(true)
      expect(tools.tools.find(tool => tool.name === "underleaf_document")?.annotations?.destructiveHint).toBe(true)

      const result = await client.callTool({
        name: "underleaf_apply",
        arguments: {
          action: "operations",
          apiVersion: AGENT_API_VERSION,
          operationId: "mcp-operation-1",
          target: { kind: "local", path: "/project/doc.underleaf" },
          expectedRevision: { fileDigest: "before" },
          operations: [{ name: "setTitle", args: { title: "Updated" } }],
        },
      })
      const structured = result.structuredContent as Record<string, unknown>
      expect(apply).toHaveBeenCalledTimes(1)
      expect(structured).toMatchObject({ ok: true, operationId: "mcp-operation-1" })
      expect(structured).not.toHaveProperty("bytes")
      expect(JSON.stringify(structured)).not.toContain("must-not-leak")
      expect(JSON.stringify(structured)).not.toContain("accessToken")

      await client.callTool({
        name: "underleaf_render",
        arguments: { target: { kind: "local", path: "/project/draft.underleaf" }, operationId: "render-operation-1", format: "pdf" },
      })
      expect(startRender.mock.calls[0]?.[0]).toMatchObject({ operationId: "render-operation-1", format: "pdf" })
    } finally {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    }
  })

  it("rejects malformed tool arguments at the protocol boundary before domain dispatch", async () => {
    const server = new McpServer({ name: "underleaf-test", version: "1.0.0" })
    const client = new Client({ name: "underleaf-test-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const apply = vi.fn()
    const runtime = {
      actor: { source: "internal" },
      discovery: { capabilities: () => ({}), operation: () => null, nodeSchema: () => null, fonts: async () => [], presets: async () => [], formats: async () => [] },
      operations: { apply, receipt: async () => null },
    } as unknown as UnderleafAgentRuntime
    registerUnderleafTools(server, runtime, process.cwd())
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const result = await client.callTool({
        name: "underleaf_apply",
        arguments: { action: "operations", target: { kind: "local", path: "/project/doc.underleaf" }, operations: [] },
      })
      expect(result.isError).toBe(true)
      expect(apply).not.toHaveBeenCalled()
    } finally {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    }
  })

  it("serves bounded, sanitized resources through the official SDK resource templates", async () => {
    const server = new McpServer({ name: "underleaf-resource-test", version: "1.0.0" })
    const client = new Client({ name: "underleaf-resource-test-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const bytes = new Uint8Array([0, 1, 2, 3])
    let documentPayload: unknown = {
      documentId: "doc-1",
      title: "Resource document",
      revision: "sha256:revision",
      publishing: {},
      variables: [],
      content: [{ id: "p-1", type: "p", children: [{ text: "bounded content" }] }],
      pagination: { offset: 0, limit: 10, totalItems: 1, hasMore: false },
      embeddedBytes: bytes,
      optionalMetadata: undefined,
      optionalSequence: [undefined],
      accessToken: "resource-secret",
    }
    const runtime = {
      actor: { source: "internal" },
      discovery: {
        capabilities: () => ({ apiVersion: AGENT_API_VERSION }),
        operation: () => null,
        nodeSchema: () => null,
        fonts: async () => [],
        presets: async () => [],
        formats: async () => [],
      },
      documents: {
        read: vi.fn(async () => documentPayload),
      },
      imports: {
        readReview: vi.fn(async (reviewId: string) => ({
          reviewId,
          createdAt: "2026-10-11T00:00:00.000Z",
          converterVersion: "1",
          sourceDigest: "a".repeat(64),
          settingsDigest: `sha256:${"c".repeat(64)}`,
          expiresAt: "2026-10-11T01:00:00.000Z",
          ...(reviewId === "review-target"
            ? { target: { kind: "local" as const, path: "/private/review-target.underleaf" } }
            : { destination: { kind: "local" as const, path: "/private/import-target.underleaf" } }),
          candidate: { title: "Review", content: [{ id: "review-p", type: "p", children: [{ text: "review content" }] }] },
          assets: [{ nodeId: "image-1", assetId: "image-1:sha256", mimeType: "image/png", sha256: "b".repeat(64), bytes }],
          diagnostics: [],
          pagination: { offset: 0, limit: 10, totalItems: 1, hasMore: false },
        })),
      },
      jobs: {
        artifact: vi.fn(async () => ({ artifact: { artifactId: "artifact-1", format: "pdf", filePath: "/private/local/report.pdf", byteLength: 4 } })),
      },
      templates: {
        read: vi.fn(async () => ({
          summary: { id: "template-1", title: "Template", updatedAt: "2026-10-11T00:00:00.000Z", visibility: "personal", revision: "sha256:template" },
          definition: { title: "Template", state: { title: "Template", content: [{ id: "template-p", type: "p", children: [{ text: "template content" }] }] } },
        })),
      },
      account: {
        overview: vi.fn(async () => ({ profile: "personal", user: { id: "user-1", email: "user@example.test", name: "Test User" }, usage: { history: [], today: {} }, management: { settings: "https://underleaf.test/settings" } })),
      },
      operations: { apply: vi.fn(), receipt: async () => null },
    } as unknown as UnderleafAgentRuntime

    registerUnderleafTools(server, runtime, process.cwd())
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const templates = await client.listResourceTemplates()
      const templateNames = new Set(templates.resourceTemplates.map((item) => item.name))
      for (const name of ["underleaf-document", "underleaf-import-review", "underleaf-render-artifact", "underleaf-template-page", "underleaf-account-overview"]) {
        expect(templateNames).toContain(name)
      }

      const resources = [
        "underleaf://documents/personal/doc-1/0/10",
        "underleaf://reviews/review-1/0/10",
        "underleaf://reviews/review-target/0/10",
        "underleaf://artifacts/artifact-1",
        "underleaf://templates/personal/template-1/0/10",
        "underleaf://account/personal",
      ]
      const readText = async (uri: string): Promise<string> => {
        const content = (await client.readResource({ uri })).contents[0]
        if (!content || !("text" in content)) throw new Error(`Expected a text resource for '${uri}'.`)
        return content.text
      }
      for (const uri of resources) {
        const response = await client.readResource({ uri })
        expect(response.contents).toHaveLength(1)
        const content = response.contents[0]
        if (!content || !("text" in content)) throw new Error(`Expected a text resource for '${uri}'.`)
        const text = content.text
        expect(new TextEncoder().encode(text).byteLength).toBeLessThan(512_000)
        expect(text).not.toContain("resource-secret")
        expect(text).not.toContain("/private/local")
        expect(text).not.toContain("/private/import-target")
        expect(text).not.toContain("/private/review-target")
        expect(text).not.toContain("data:image/")
      }
      const documentText = await readText(resources[0]!)
      expect(JSON.parse(documentText)).toMatchObject({ documentId: "doc-1", title: "Resource document", embeddedBytes: { byteLength: 4 }, optionalSequence: [null] })
      expect(JSON.parse(documentText)).not.toHaveProperty("optionalMetadata")
      expect(JSON.parse(await readText(resources[1]!))).toMatchObject({ assets: [{ byteLength: 4, nodeId: "image-1" }], destination: { kind: "local" } })
      expect(JSON.parse(await readText(resources[2]!))).toMatchObject({ target: { kind: "local" } })
      expect(runtime.documents.read).toHaveBeenCalledWith(expect.objectContaining({ offset: 0, limit: 10, maxBytes: 250_000 }), expect.anything())

      documentPayload = { documentId: "doc-1", invalidFunction: () => "not JSON" }
      await expect(client.readResource({ uri: resources[0]! })).rejects.toThrow("Resource data is not JSON serializable.")
    } finally {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    }
  })

  it("marks failed durable jobs as MCP tool errors", async () => {
    const server = new McpServer({ name: "underleaf-test", version: "1.0.0" })
    const client = new Client({ name: "underleaf-test-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const runtime = {
      actor: { source: "internal" },
      discovery: { capabilities: () => ({}), operation: () => null, nodeSchema: () => null, fonts: async () => [], presets: async () => [], formats: async () => [] },
      jobs: { status: async () => ({ jobId: "job-1", status: "failed", diagnostics: [{ code: "RENDER_FAILED", severity: "error", message: "Rendering failed." }], artifacts: [], createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z", canCancel: false }) },
    } as unknown as UnderleafAgentRuntime
    registerUnderleafTools(server, runtime, process.cwd())
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const result = await client.callTool({ name: "underleaf_read", arguments: { action: "job_status", jobId: "job-1" } })
      expect(result.isError).toBe(true)
      expect(result.structuredContent).toMatchObject({ jobId: "job-1", status: "failed" })
    } finally {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    }
  })

  it("rejects a zero job wait timeout before dispatching to the runtime", async () => {
    const server = new McpServer({ name: "underleaf-job-wait-test", version: "1.0.0" })
    const client = new Client({ name: "underleaf-job-wait-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const wait = vi.fn()
    const runtime = {
      actor: { source: "internal" },
      discovery: { capabilities: () => ({}), operation: () => null, nodeSchema: () => null, fonts: async () => [], presets: async () => [], formats: async () => [] },
      jobs: { wait },
    } as unknown as UnderleafAgentRuntime
    registerUnderleafTools(server, runtime, process.cwd())
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const result = await client.callTool({ name: "underleaf_read", arguments: { action: "job_wait", jobId: "job-1", timeoutMs: 0 } })
      expect(result.isError).toBe(true)
      expect(wait).not.toHaveBeenCalled()
    } finally {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    }
  })

  it("contains cyclic and oversized domain error details within a valid MCP error result", async () => {
    const server = new McpServer({ name: "underleaf-error-boundary-test", version: "1.0.0" })
    const client = new Client({ name: "underleaf-error-boundary-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    const status = vi.fn()
      .mockRejectedValueOnce(new ApplicationServiceError("INTERNAL", "A cyclic detail failed.", false, undefined, cyclic))
      .mockRejectedValueOnce(new ApplicationServiceError("INTERNAL", "An oversized detail failed.", false, undefined, { payload: "x".repeat(2_100_000) }))
      .mockRejectedValueOnce(Object.assign(new Error("The browser response is malformed."), { name: "AgentBridgeError", code: "INVALID_RESPONSE" }))
      .mockRejectedValueOnce(Object.assign(new Error("The tool arguments are invalid."), { name: "AgentBridgeError", code: "INVALID_ARGUMENTS" }))
    const runtime = {
      actor: { source: "internal" },
      discovery: { capabilities: () => ({}), operation: () => null, nodeSchema: () => null, fonts: async () => [], presets: async () => [], formats: async () => [] },
      jobs: { status },
    } as unknown as UnderleafAgentRuntime
    registerUnderleafTools(server, runtime, process.cwd())
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const cyclicResult = await client.callTool({ name: "underleaf_read", arguments: { action: "job_status", jobId: "job-1" } })
      expect(cyclicResult.isError).toBe(true)
      expect(cyclicResult.structuredContent).toMatchObject({ ok: false, error: { code: "INTERNAL", message: "A cyclic detail failed." } })
      expect(cyclicResult.structuredContent).not.toHaveProperty("error.details")

      const oversizedResult = await client.callTool({ name: "underleaf_read", arguments: { action: "job_status", jobId: "job-2" } })
      expect(oversizedResult.isError).toBe(true)
      const serializedError = JSON.stringify(oversizedResult.structuredContent) ?? ""
      expect(new TextEncoder().encode(serializedError).byteLength).toBeLessThan(2_000_000)
      expect(oversizedResult.structuredContent).toMatchObject({ ok: false, error: { code: "INTERNAL", retryable: false } })
      expect(oversizedResult.structuredContent).not.toHaveProperty("error.details")

      const invalidResponse = await client.callTool({ name: "underleaf_read", arguments: { action: "job_status", jobId: "job-3" } })
      expect(invalidResponse.isError).toBe(true)
      expect(invalidResponse.structuredContent).toMatchObject({ ok: false, error: { code: "INTERNAL", details: { bridgeCode: "INVALID_RESPONSE" } } })

      const invalidArguments = await client.callTool({ name: "underleaf_read", arguments: { action: "job_status", jobId: "job-4" } })
      expect(invalidArguments.isError).toBe(true)
      expect(invalidArguments.structuredContent).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", details: { bridgeCode: "INVALID_ARGUMENTS" } } })
    } finally {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    }
  })

  it("decodes percent-encoded resource path variables before dispatch", async () => {
    const server = new McpServer({ name: "underleaf-resource-encoding-test", version: "1.0.0" })
    const client = new Client({ name: "underleaf-resource-encoding-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const reviewId = "review/with space%2F"
    const readReview = vi.fn(async (id: string) => ({
      reviewId: id,
      createdAt: "2026-10-11T00:00:00.000Z",
      converterVersion: "1",
      sourceDigest: "a".repeat(64),
      settingsDigest: `sha256:${"c".repeat(64)}`,
      expiresAt: "2026-10-11T01:00:00.000Z",
      candidate: { title: "Encoded review", content: [] },
      assets: [],
      diagnostics: [],
    }))
    const runtime = {
      actor: { source: "internal" },
      discovery: { capabilities: () => ({}), operation: () => null, nodeSchema: () => null, fonts: async () => [], presets: async () => [], formats: async () => [] },
      imports: { readReview },
    } as unknown as UnderleafAgentRuntime
    registerUnderleafTools(server, runtime, process.cwd())
    try {
      await server.connect(serverTransport)
      await client.connect(clientTransport)
      const uri = `underleaf://reviews/${encodeURIComponent(reviewId)}/0/10`
      const response = await client.readResource({ uri })
      expect(readReview).toHaveBeenCalledWith(reviewId, { offset: 0, limit: 10 }, expect.anything())
      const content = response.contents[0]
      if (!content || !("text" in content)) throw new Error("Expected a text resource response.")
      expect(JSON.parse(content.text)).toMatchObject({ reviewId })
    } finally {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    }
  })
})
