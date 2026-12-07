// Dumps the static reference data the MCP server serves: bun crates/underleaf-mcp/tests/gen-assets.ts
import { writeFileSync } from "node:fs"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { registerUnderleafTools } from "../../../packages/mcp-server/src/tools/index"
import { createDiscovery } from "../../../packages/runtime-node/src/discovery"
import { BUILTIN_FORMAT_SPECS } from "../../../packages/document-core/src/format-spec-builtin"
import { CANONICAL_ELEMENT_TYPES } from "../../../packages/document-core/src/schema"
import { serverInstructions } from "../../../packages/mcp-server/src/instructions"

const out = (name: string, value: unknown) => writeFileSync(new URL(`../assets/${name}`, import.meta.url), JSON.stringify(value, null, 1))
const discovery = createDiscovery()
const server = new McpServer({ name: "underleaf", version: "1.0.0" })
const client = new Client({ name: "dump", version: "1.0.0" })
const [a, b] = InMemoryTransport.createLinkedPair()
registerUnderleafTools(server, { actor: { source: "internal" }, discovery } as never, process.cwd())
await Promise.all([server.connect(a), client.connect(b)])
const { tools } = await client.listTools()
const { resources } = await client.listResources()
const contents = []
for (const r of resources) contents.push({ ...r, contents: (await client.readResource({ uri: r.uri })).contents })
out("tools.json", tools)
out("resources.json", contents)
out("capabilities.json", discovery.capabilities())
const nodeTypes = new Set<string>(CANONICAL_ELEMENT_TYPES)
const nodes: Record<string, unknown> = {}
for (const type of nodeTypes) { const schema = discovery.nodeSchema(type); if (schema) nodes[type] = schema }
out("node-schemas.json", nodes)
out("fonts.json", await discovery.fonts())
out("formats.json", await discovery.formats())
out("format-specs.json", BUILTIN_FORMAT_SPECS)
writeFileSync(new URL("../assets/instructions.txt", import.meta.url), serverInstructions("{{ROOT}}"))
console.log(Object.keys(nodes).length, "node schemas;", tools.length, "tools")
