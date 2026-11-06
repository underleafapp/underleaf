import { describe, expect, it } from "vitest"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { getRegisteredMcpToolNames } from "./tools/common"
import { registerUnderleafTools } from "./tools/index"

const runtime = { actor: { source: "internal" } } as unknown as UnderleafAgentRuntime

describe("MCP tool sets", () => {
  it("core offers only the tools for writing documents, and their read actions", () => {
    const all = new McpServer({ name: "all", version: "1" })
    registerUnderleafTools(all, runtime, process.cwd())
    const core = new McpServer({ name: "core", version: "1" })
    registerUnderleafTools(core, runtime, process.cwd(), "core")
    const coreNames = [...getRegisteredMcpToolNames(core)].sort()
    expect(coreNames).toEqual(["underleaf_apply", "underleaf_document", "underleaf_history", "underleaf_read", "underleaf_render"])
    expect(getRegisteredMcpToolNames(all).size).toBe(12)
  })
})
