import { describe, expect, it, vi } from "vitest"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import WebSocket from "ws"
import { AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { registerUnderleafTools } from "./tools/index"
import { createUnderleafMcpServer } from "./server"

describe("Underleaf MCP server protocol integration", () => {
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
      expect(toolNames).toContain("underleaf_capabilities")
      expect(toolNames).toContain("underleaf_document_apply")
      expect(toolNames).toContain("underleaf_ai_answer")
      expect(toolNames).toContain("underleaf_import_commit")
      expect(toolNames).toContain("underleaf_import_start")
      for (const tool of tools.tools) {
        expect(tool.annotations).toMatchObject({ readOnlyHint: expect.any(Boolean), destructiveHint: expect.any(Boolean), openWorldHint: expect.any(Boolean) })
        if (tool.annotations?.readOnlyHint) expect(tool.annotations.destructiveHint).toBe(false)
      }
      expect(tools.tools.find(tool => tool.name === "underleaf_documents_create")?.annotations?.destructiveHint).toBe(false)
      expect(tools.tools.find(tool => tool.name === "underleaf_document_apply")?.annotations?.destructiveHint).toBe(true)
      expect(tools.tools.find(tool => tool.name === "underleaf_document_delete")?.annotations?.destructiveHint).toBe(true)

      const result = await client.callTool({
        name: "underleaf_document_apply",
        arguments: {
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
        name: "underleaf_render_start",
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
        name: "underleaf_document_apply",
        arguments: { target: { kind: "local", path: "/project/doc.underleaf" }, operations: [] },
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
      const result = await client.callTool({ name: "underleaf_job_status", arguments: { jobId: "job-1" } })
      expect(result.isError).toBe(true)
      expect(result.structuredContent).toMatchObject({ jobId: "job-1", status: "failed" })
    } finally {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    }
  })

  it("hosts the existing pinned live browser relay inside the unified official SDK server", async () => {
    const relayTools = [{
      name: "legacyEcho",
      description: "Echo a value through the connected Underleaf page.",
      inputSchema: {
        type: "object",
        properties: { value: { type: "string", minLength: 1, maxLength: 100 } },
        required: ["value"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    }]
    const runtime = {
      actor: { source: "internal" },
      discovery: { capabilities: () => ({}), operation: () => null, nodeSchema: () => null, fonts: async () => [], presets: async () => [], formats: async () => [] },
      operations: { apply: async () => ({ ok: true }), receipt: async () => null },
    } as unknown as UnderleafAgentRuntime
    const controller = await createUnderleafMcpServer({
      projectRoot: process.cwd(),
      runtime,
      live: true,
      liveRelayOptions: { port: 0, allowedOrigins: new Set(["http://localhost:5173"]), listTimeoutMs: 1_000, callTimeoutMs: 2_000 },
    })
    const client = new Client({ name: "unified-live-bridge-test", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const first = "tab-one-0001"
    const second = "tab-two-0002"
    let firstSocket: WebSocket | undefined
    let secondSocket: WebSocket | undefined

    try {
      await controller.server.connect(serverTransport)
      await client.connect(clientTransport)
      expect((await client.listTools()).tools.map((tool) => tool.name)).toContain("underleaf_document_apply")

      firstSocket = await connectLiveBrowser(controller.liveEndpoint!, first, "First draft", relayTools)
      const firstTools = await waitForLiveTool(client, "legacyEcho")
      expect(firstTools).toContain("listUnderleafTabs")
      expect(firstTools).toContain("selectUnderleafTab")

      const listed = await client.callTool({ name: "listUnderleafTabs", arguments: {} })
      expect(listed.structuredContent).toMatchObject({ selectedTabId: first, connectedTabCount: 1 })
      await client.callTool({ name: "selectUnderleafTab", arguments: { tabId: first } })
      const echoed = await client.callTool({ name: "legacyEcho", arguments: { value: "from browser" } })
      expect(echoed.structuredContent).toMatchObject({ success: true, value: "from browser" })

      secondSocket = await connectLiveBrowser(controller.liveEndpoint!, second, "Second draft", relayTools)
      await waitForLiveTabCount(client, 2)
      firstSocket.close()
      await waitForLiveToolRemoval(client, "legacyEcho")
      const selected = await client.callTool({ name: "listUnderleafTabs", arguments: {} })
      expect(selected.structuredContent).toMatchObject({ selectedTabId: first, connectedTabCount: 1 })
      expect((selected.structuredContent as { tabs: Array<{ tabId: string; selected: boolean }> }).tabs).toContainEqual({
        tabId: second,
        title: "Second draft",
        url: "https://underleaf.xyz/new?draft=doc",
        connected: true,
        selected: false,
        toolCount: 1,
      })
    } finally {
      firstSocket?.terminate()
      secondSocket?.terminate()
      await client.close().catch(() => undefined)
      await controller.close().catch(() => undefined)
    }
  }, 15_000)
})

type RelayTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint: boolean; openWorldHint?: boolean }
}

async function connectLiveBrowser(endpoint: string, tabId: string, title: string, tools: RelayTool[]): Promise<WebSocket> {
  const socket = new WebSocket(endpoint, { origin: "http://localhost:5173" })
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("The live bridge did not open.")), 2_000)
    socket.once("error", (error) => { clearTimeout(timeout); reject(error) })
    socket.once("open", () => {
      socket.on("message", (bytes) => {
        const message = JSON.parse(bytes.toString()) as { type?: string; id?: string; method?: string; name?: string; args?: { value?: string } }
        if (message.type === "ready") {
          clearTimeout(timeout)
          resolve()
        } else if (message.type === "request" && message.id) {
          const result = message.method === "getTools"
            ? tools
            : { success: true, value: message.args?.value }
          socket.send(JSON.stringify({ type: "response", id: message.id, result }))
        }
      })
      socket.send(JSON.stringify({
        type: "hello",
        protocolVersion: 1,
        tabId,
        page: { title, url: "https://underleaf.xyz/new?draft=doc" },
        tools,
      }))
    })
  })
  return socket
}

async function waitForLiveTool(client: Client, name: string): Promise<string[]> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const names = (await client.listTools()).tools.map((tool) => tool.name)
    if (names.includes(name)) return names
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`The live MCP tool '${name}' was not registered.`)
}

async function waitForLiveToolRemoval(client: Client, name: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (!(await client.listTools()).tools.some((tool) => tool.name === name)) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`The disconnected live MCP tool '${name}' remained registered.`)
}

async function waitForLiveTabCount(client: Client, count: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await client.callTool({ name: "listUnderleafTabs", arguments: {} })
    if ((result.structuredContent as Record<string, unknown> | undefined)?.connectedTabCount === count) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`The live bridge did not report ${count} connected tabs.`)
}
