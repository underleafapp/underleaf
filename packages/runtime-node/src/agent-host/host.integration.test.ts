import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { LocalAgentEvent } from "@underleaf/contracts/agent/local-agent"
import { createLocalAgentHost, findOnPath } from "./host"

let directory: string

beforeEach(async () => { directory = await mkdtemp(path.join(tmpdir(), "underleaf-agent-host-")) })
afterEach(async () => { await rm(directory, { recursive: true, force: true }) })

/** A stand-in for `claude`: records its argv, cwd and stdin, then runs `body`. */
async function fakeAgent(body: string): Promise<string> {
  const script = path.join(directory, "fake-agent.mjs")
  await writeFile(script, `#!${process.execPath}
import { writeFileSync } from "node:fs"
let input = ""
process.stdin.setEncoding("utf8")
process.stdin.on("data", (chunk) => { input += chunk })
process.stdin.on("end", async () => {
  writeFileSync(${JSON.stringify(path.join(directory, "call.json"))}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), input, claudecode: process.env.CLAUDECODE ?? null }))
  const emit = (event) => process.stdout.write(JSON.stringify(event) + "\\n")
  ${body}
})
`)
  await chmod(script, 0o755)
  return script
}

async function run(executable: string | undefined, signal = new AbortController().signal, resume?: string) {
  const host = createLocalAgentHost({ root: directory, launcher: ["/opt/underleaf"], resolveCommand: async () => executable, env: { ...process.env, CLAUDECODE: "1" } })
  const events: LocalAgentEvent[] = []
  await host.run({ agent: "claude", prompt: "Shorten the abstract.", file: path.join(directory, "paper.underleaf"), ...(resume ? { resume } : {}) }, (event) => events.push(event), signal)
  return events
}

// The fake agents are `#!` scripts, which Windows cannot spawn directly.
describe.skipIf(process.platform === "win32")("local agent host", () => {
  it("starts the agent beside the file with the prompt on stdin and reports its events", async () => {
    const agent = await fakeAgent(`
  emit({ type: "system", subtype: "init", session_id: "s-1" })
  emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "mcp__underleaf__underleaf_read", input: { action: "document_read" } }] } })
  emit({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } })
  emit({ type: "assistant", message: { content: [{ type: "text", text: "Shortened it." }] } })
  emit({ type: "result", subtype: "success", is_error: false, result: "Shortened it." })`)
    const events = await run(agent)
    expect(events).toEqual([
      { type: "session", id: "s-1" },
      { type: "tool", id: "t1", name: "underleaf_read", action: "document_read" },
      { type: "tool-result", id: "t1", ok: true },
      { type: "text", text: "Shortened it." },
      { type: "done", ok: true },
    ])
    const call = JSON.parse(await readFile(path.join(directory, "call.json"), "utf8"))
    expect(await realpath(call.cwd)).toBe(await realpath(directory))
    expect(call.input).toContain(path.join(directory, "paper.underleaf"))
    expect(call.input).toMatch(/Shorten the abstract\.$/)
    expect(call.claudecode).toBeNull()
    const config = JSON.parse(call.argv[call.argv.indexOf("--mcp-config") + 1])
    expect(config.mcpServers.underleaf).toMatchObject({ command: "/opt/underleaf", args: ["mcp", "serve", "--root", path.resolve(directory), "--no-editor"] })
  })

  it("ends with the agent's last error line when it exits without a result", async () => {
    const agent = await fakeAgent(`process.stderr.write("warming up\\nError: not signed in\\n"); process.exit(1)`)
    expect(await run(agent)).toEqual([{ type: "done", ok: false, error: "Error: not signed in" }])
  })

  it("stops the agent when the run is aborted", async () => {
    const agent = await fakeAgent(`emit({ type: "system", subtype: "init", session_id: "s-2" }); setInterval(() => undefined, 1000)`)
    const controller = new AbortController()
    const started = Date.now()
    const events = run(agent, controller.signal)
    setTimeout(() => controller.abort(), 300)
    expect((await events).at(-1)).toEqual({ type: "done", ok: false, cancelled: true })
    expect(Date.now() - started).toBeLessThan(4000)
  })

  it("reports a missing agent without starting anything", async () => {
    const events = await run(undefined)
    expect(events).toEqual([{ type: "done", ok: false, error: "Claude was not found on this computer. Install it and sign in, then try again." }])
  })

  it("lists agents and finds commands on PATH", async () => {
    const agent = await fakeAgent("")
    await rm(path.join(directory, "claude"), { force: true })
    await writeFile(path.join(directory, "claude"), "#!/bin/sh\n")
    await chmod(path.join(directory, "claude"), 0o755)
    expect(await findOnPath("claude", { PATH: directory })).toBe(path.join(directory, "claude"))
    expect(await findOnPath("codex", { PATH: directory })).toBeUndefined()
    const host = createLocalAgentHost({ root: directory, launcher: ["/opt/underleaf"], resolveCommand: async (id) => id === "claude" ? agent : undefined, models: async () => [] })
    expect(await host.list()).toEqual([
      { id: "claude", name: "Claude", available: true, signedIn: true, models: [] },
      { id: "codex", name: "Codex", available: false, models: [] },
      { id: "antigravity", name: "Antigravity", available: false, models: [] },
    ])
  })
})
