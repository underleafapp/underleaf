import { describe, expect, it, vi } from "vitest"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { action, buildAdvertisement } from "./tools/action-tool"
import { registerUnderleafTools } from "./tools/index"

describe("action tool advertisement", () => {
  it("lists required and optional fields, enums and literal constants for every action", () => {
    const advertisement = buildAdvertisement("Summary.", {
      go: action({ schema: z.object({ id: z.string(), mode: z.enum(["a", "b"]), limit: z.number().default(5), nested: z.object({ x: z.string() }).optional(), confirm: z.literal(true) }).strict(), run: () => ({}) }),
      stop: action({ schema: z.object({ id: z.string() }).strict(), run: () => ({}) }),
    })
    expect(advertisement.description).toContain("go{id,mode:a|b,limit?,nested?,confirm=true}")
    expect(advertisement.description).toContain("stop{id}")
    const advertised = z.toJSONSchema(advertisement.schema, { io: "input" }) as { required: string[]; properties: Record<string, { enum?: string[] }> }
    expect(advertised.required).toEqual(expect.arrayContaining(["action", "id"]))
    expect(advertised.required).not.toContain("mode")
    expect(advertised.properties.action?.enum).toEqual(["go", "stop"])
  })
})

describe("consolidated tool annotations and strictness", () => {
  async function connect(runtime: unknown) {
    const server = new McpServer({ name: "t", version: "1" })
    const client = new Client({ name: "c", version: "1" })
    const [a, b] = InMemoryTransport.createLinkedPair()
    registerUnderleafTools(server, runtime as UnderleafAgentRuntime, process.cwd())
    await Promise.all([server.connect(a), client.connect(b)])
    return { client, close: async () => { await client.close(); await server.close() } }
  }

  it("keeps every read-only action in one read-only tool and mutations in non-read-only tools", async () => {
    const { client, close } = await connect({ actor: { source: "internal" } })
    try {
      const { tools } = await client.listTools()
      const read = tools.find((tool) => tool.name === "underleaf_read")!
      expect(read.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
      expect(read.inputSchema.required).toContain("action")
      const readActions = (read.inputSchema.properties!.action as { enum: string[] }).enum
      for (const mutating of ["create", "rename", "delete", "operations", "set_publishing", "cancel", "export", "add", "restore", "commit", "push", "logout"]) {
        expect(readActions).not.toContain(mutating)
      }
      for (const tool of tools.filter((candidate) => candidate.name !== "underleaf_read")) {
        expect(tool.annotations?.readOnlyHint, tool.name).toBe(false)
        expect(tool.inputSchema.required ?? [], tool.name).toContain(tool.name === "underleaf_render" ? "target" : "action")
        // No read-only verb may be hidden in a tool that prompts for approval.
        const actions = (tool.inputSchema.properties?.action as { enum?: string[] } | undefined)?.enum ?? []
        for (const name of ["list", "status", "wait", "diff", "receipt", "preview", "profiles", "variables", "publishing", "link"]) expect(actions, tool.name).not.toContain(name)
      }
    } finally { await close() }
  })

  it("tells the agent which fields the chosen action needs and still rejects loosened input", async () => {
    const apply = vi.fn()
    const { client, close } = await connect({ actor: { source: "internal" }, operations: { apply } })
    try {
      const missing = await client.callTool({ name: "underleaf_document", arguments: { action: "rename", target: { kind: "local", path: "/p/a.underleaf" } } })
      expect(missing.isError).toBe(true)
      const text = JSON.stringify(missing.structuredContent)
      expect(text).toContain("Fields for action rename")
      expect(text).toContain("title")
      expect(text).toContain("expectedRevision")

      const unknownAction = await client.callTool({ name: "underleaf_document", arguments: { action: "nope" } })
      expect(unknownAction.isError).toBe(true)
      expect(JSON.stringify(unknownAction.content)).toContain("rename")

      const envelope = { action: "operations", apiVersion: 1, operationId: "op-1", target: { kind: "local", path: "/p/a.underleaf" }, operations: [{ name: "setTitle", args: { title: "T" } }] }
      const extra = await client.callTool({ name: "underleaf_apply", arguments: { ...envelope, expectedRevision: { fileDigest: "d" }, surprise: 1 } })
      expect(extra.isError).toBe(true)
      // Revision/target pairing from the envelope refinement must still be enforced.
      const mismatched = await client.callTool({ name: "underleaf_apply", arguments: { ...envelope, expectedRevision: { revision: "r", serverVersion: 1 } } })
      expect(mismatched.isError).toBe(true)
      expect(apply).not.toHaveBeenCalled()
    } finally { await close() }
  })

  it("strips secrets from read action results", async () => {
    const { client, close } = await connect({
      actor: { source: "internal" },
      auth: { listProfiles: async () => [{ name: "default", accessToken: "leak", refreshToken: "leak", bytes: new Uint8Array([1]) }] },
    })
    try {
      const result = await client.callTool({ name: "underleaf_read", arguments: { action: "auth_profiles" } })
      expect(JSON.stringify(result)).not.toMatch(/leak|bytes/)
      expect(JSON.stringify(result.structuredContent)).toContain("default")
    } finally { await close() }
  })

  it("serves the operations guide when discovery fails", async () => {
    const { client, close } = await connect({ actor: { source: "internal" }, discovery: { capabilities: () => { throw new Error("offline") } } })
    try {
      const guide = await client.readResource({ uri: "underleaf://guide/operations" })
      expect(guide.contents[0]).toMatchObject({ text: expect.stringContaining("catalog is unavailable") })
    } finally { await close() }
  })
})
