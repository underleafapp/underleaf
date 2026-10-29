import { mkdtemp, rm } from "node:fs/promises"
import { spawn } from "node:child_process"
import os from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { describe, expect, it } from "vitest"

describe("Underleaf MCP stdio subprocess integration", () => {
  it("handles a rejected shutdown triggered by an already-aborted signal without an unhandled rejection", async () => {
    const script = [
      "import { runMcpServer } from './packages/mcp-server/src/server.ts'",
      "const controller = new AbortController()",
      "controller.abort()",
      "const runtime = { actor: { source: 'test' }, close: async () => { throw new Error('intentional close failure') } }",
      "await runMcpServer({ projectRoot: process.cwd(), runtime, signal: controller.signal })",
    ].join("; ")
    const child = spawn("bun", ["-e", script], { cwd: process.cwd(), stdio: ["pipe", "pipe", "pipe"] })
    let stderr = ""
    child.stderr.setEncoding("utf8")
    child.stderr.on("data", (chunk: string) => { stderr += chunk })
    const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      child.once("error", reject)
      child.once("close", (code, signal) => resolve({ code, signal }))
    })
    const timeout = setTimeout(() => child.kill("SIGKILL"), 10_000)
    try {
      const result = await exit
      expect(result.code).toBe(0)
      expect(stderr).toContain("Underleaf MCP server shutdown failed:")
      expect(stderr).not.toMatch(/unhandled.*rejection/i)
    } finally {
      clearTimeout(timeout)
      child.kill("SIGKILL")
    }
  }, 15_000)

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
      expect(names).toContain("underleaf_read")
      expect(names).toContain("underleaf_apply")
      expect(names).toContain("underleaf_render")
      expect(names).toContain("underleaf_import")
      expect([...names].filter((name) => name.startsWith("underleaf_ai_"))).toEqual([])

      const result = await client.callTool({
        name: "underleaf_read",
        arguments: { action: "document_list", scope: { kind: "local", rootPath: projectRoot }, limit: 20 },
      })
      expect(result.isError).not.toBe(true)
      expect(result.structuredContent).toMatchObject({ documents: [], truncated: false })
      // The operations guide must work for a real local-only, unauthenticated runtime.
      const guide = await client.readResource({ uri: "underleaf://guide/operations" })
      expect(guide.contents[0]).toMatchObject({ text: expect.stringMatching(/Operation catalog \([1-9]\d*\)/) })
    } finally {
      await client.close().catch(() => undefined)
      await rm(projectRoot, { recursive: true, force: true })
      await rm(stateDirectory, { recursive: true, force: true })
    }
  }, 30_000)
})
