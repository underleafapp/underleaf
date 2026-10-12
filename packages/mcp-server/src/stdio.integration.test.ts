import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { describe, expect, it } from "vitest"

describe("Underleaf MCP stdio subprocess integration", () => {
  it("serves the real CLI MCP process through the official SDK transport", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-mcp-project-"))
    const stateDirectory = await mkdtemp(path.join(os.tmpdir(), "underleaf-mcp-state-"))
    const entrypoint = path.resolve(process.cwd(), "packages/cli/src/bin.ts")
    const transport = new StdioClientTransport({
      command: "bun",
      args: [entrypoint, "mcp", "serve", "--root", projectRoot, "--state-directory", stateDirectory],
      cwd: process.cwd(),
      stderr: "pipe",
    })
    const client = new Client({ name: "underleaf-mcp-process-test", version: "1.0.0" })

    try {
      await client.connect(transport)
      const { tools } = await client.listTools()
      const names = new Set(tools.map((tool) => tool.name))
      expect(names).toContain("underleaf_capabilities")
      expect(names).toContain("underleaf_document_apply")
      expect(names).toContain("underleaf_ai_apply_turn")
      expect(names).toContain("underleaf_import_start")

      const result = await client.callTool({
        name: "underleaf_documents_list",
        arguments: { scope: { kind: "local", rootPath: projectRoot }, limit: 20 },
      })
      expect(result.isError).not.toBe(true)
      expect(result.structuredContent).toMatchObject({ documents: [], truncated: false })
    } finally {
      await client.close().catch(() => undefined)
      await rm(projectRoot, { recursive: true, force: true })
      await rm(stateDirectory, { recursive: true, force: true })
    }
  }, 30_000)
})
