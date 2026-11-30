import { describe, expect, it } from "vitest"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { getRegisteredMcpToolNames } from "./tools/common"
import { registerUnderleafTools } from "./tools/index"

const runtime = { actor: { source: "internal" } } as unknown as UnderleafAgentRuntime

describe("MCP tool set", () => {
  it("offers one tool set, with every tool", () => {
    const server = new McpServer({ name: "all", version: "1" })
    registerUnderleafTools(server, runtime, process.cwd())
    expect(getRegisteredMcpToolNames(server).size).toBe(10)
  })
})
