import { describe, expect, it } from "vitest"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { registerUnderleafTools } from "./tools/index"

/** Agents load the entire tools/list into context, so its size is a hard product budget. */
const MAX_ESTIMATED_TOKENS = 8_000
const CHARACTERS_PER_TOKEN = 3.5
const MAX_TOOLS = 20

describe("MCP tools/list token budget", () => {
  it("keeps the advertised tool surface within the context budget", async () => {
    const server = new McpServer({ name: "underleaf-budget", version: "1.0.0" })
    const client = new Client({ name: "underleaf-budget-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    registerUnderleafTools(server, { actor: { source: "internal" } } as unknown as UnderleafAgentRuntime, process.cwd())
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
    try {
      const { tools } = await client.listTools()
      const sizes = tools.map((tool) => ({ name: tool.name, chars: JSON.stringify(tool).length }))
        .sort((a, b) => b.chars - a.chars)
      const total = JSON.stringify(tools).length
      const estimate = Math.ceil(total / CHARACTERS_PER_TOKEN)
      const report = `${tools.length} tools, ${total} chars, ~${estimate} tokens (budget ${MAX_ESTIMATED_TOKENS})\n`
        + sizes.map(({ name, chars }) => `  ${name}: ${chars} chars (~${Math.ceil(chars / CHARACTERS_PER_TOKEN)} tokens)`).join("\n")
      if (process.env.UNDERLEAF_PRINT_TOOL_SIZES) console.info(report)
      expect(estimate, report).toBeLessThanOrEqual(MAX_ESTIMATED_TOKENS)
      expect(tools.length, report).toBeLessThanOrEqual(MAX_TOOLS)
    } finally {
      await client.close()
      await server.close()
    }
  })

  it("serves generated guides and rejects unknown actions or fields with a precise message", async () => {
    const server = new McpServer({ name: "underleaf-budget", version: "1.0.0" })
    const client = new Client({ name: "underleaf-budget-client", version: "1.0.0" })
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
    const runtime = {
      actor: { source: "internal" },
      discovery: { capabilities: () => ({ operations: [{ id: "setTitle", description: "Rename the document.", destructive: false }] }) },
    } as unknown as UnderleafAgentRuntime
    registerUnderleafTools(server, runtime, process.cwd())
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
    try {
      const academic = await client.readResource({ uri: "underleaf://guide/academic" })
      expect(academic.contents[0]).toMatchObject({ text: expect.stringContaining("bibliography") })
      const operations = await client.readResource({ uri: "underleaf://guide/operations" })
      expect(operations.contents[0]).toMatchObject({ text: expect.stringContaining("`setTitle`") })

      const unknownField = await client.callTool({ name: "underleaf_read", arguments: { action: "document_link", target: { kind: "local", path: "/p/a.underleaf" }, extra: true } })
      expect(unknownField.isError).toBe(true)
      expect(JSON.stringify(unknownField.structuredContent)).toContain("extra")
      const missing = await client.callTool({ name: "underleaf_document", arguments: { action: "delete", target: { kind: "local", path: "/p/a.underleaf" } } })
      expect(missing.isError).toBe(true)
      expect(JSON.stringify(missing.structuredContent)).toContain("expectedRevision")
    } finally {
      await client.close()
      await server.close()
    }
  })
})
