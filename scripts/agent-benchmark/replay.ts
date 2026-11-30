/**
 * Replay a benchmark run's MCP calls against this checkout with no model in the loop, timing each:
 *   bun scripts/agent-benchmark/replay.ts <calls.json> [<root>]
 * calls.json is [{tool, args}] (extract with `python3 scripts/agent-benchmark/calls.py runs/<name>/<phase>.jsonl`).
 * Paths in the arguments are rewritten from the original run folder to <root>.
 */
import { mkdtempSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const [callsFile, rootArg] = process.argv.slice(2)
const root = rootArg ?? mkdtempSync(path.join(os.tmpdir(), "ul-replay-"))
const calls = JSON.parse(readFileSync(callsFile!, "utf8")) as { tool: string; args: Record<string, unknown> }[]
const bin = path.resolve(import.meta.dir, "../../packages/cli/src/bin.ts")
const client = new Client({ name: "replay", version: "1" })
const t0 = performance.now()
await client.connect(new StdioClientTransport({ command: "bun", args: [bin, "mcp", "serve", "--root", root], stderr: "ignore" }))
const { tools } = await client.listTools()
console.log(`connect ${(performance.now() - t0).toFixed(0)}ms, ${tools.length} tools, ${JSON.stringify(tools).length} chars`)
let revision: unknown
for (const { tool, args } of calls) {
  const text = JSON.stringify(args).replace(/"\/[^"]*?\/runs\/[^/"]+/g, JSON.stringify(root).slice(0, -1))
  const input = JSON.parse(text) as Record<string, unknown>
  if (revision && input.expectedRevision) input.expectedRevision = revision
  const t = performance.now()
  const result = await client.callTool({ name: tool, arguments: input }, undefined, { timeout: 300_000 })
  const out = (result.content as { text?: string }[])[0]?.text ?? ""
  const digest = /"expectedRevision":\{"fileDigest":"([0-9a-f]+)"\}/.exec(out)?.[1]
  if (digest) revision = { fileDigest: digest }
  console.log(`${tool}:${input.action} ${(performance.now() - t).toFixed(0)}ms ${out.length} chars -> ${out.slice(0, 400).replace(/\n/g, " ")}`)
}
await client.close()
