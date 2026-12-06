import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { LocalAgentEvent } from "@underleaf/contracts/agent/local-agent"
import { permissionOutcome, runAcp } from "./acp"

// A stand-in for `agy acp`: argv[2] is "acp", the mode comes from FAKE_ACP.
const FAKE_AGENT = `
const readline = require("node:readline")
const mode = process.env.FAKE_ACP
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n")
const rl = readline.createInterface({ input: process.stdin })
rl.on("line", (line) => {
  const m = JSON.parse(line)
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } })
  if (m.method === "session/new") {
    if (mode === "signedout") return send({ id: m.id, error: { code: -32000, message: "Authentication required" } })
    return send({ id: m.id, result: { sessionId: "s-" + (m.params.mcpServers[0] ? m.params.mcpServers[0].name : "none") } })
  }
  if (m.method === "session/load") return send({ id: m.id, error: { code: -32002, message: "gone" } })
  if (m.method === "session/prompt") {
    const update = (u) => send({ method: "session/update", params: { sessionId: "x", update: u } })
    update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Looking. " } })
    update({ sessionUpdate: "tool_call", toolCallId: "t1", title: "mcp_underleaf_underleaf_apply", kind: "other", status: "pending", rawInput: { action: "insertMarkdown" } })
    update({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed" })
    update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done" } })
    update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "." } })
    return send({ id: m.id, result: { stopReason: "end_turn" } })
  }
})
`

let directory: string
let script: string
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "acp-test-"))
  script = path.join(directory, "agent.cjs")
  await writeFile(script, FAKE_AGENT)
})
afterAll(async () => { await rm(directory, { recursive: true, force: true }) })

const base = () => ({ command: [process.execPath, script] as const, cwd: directory, name: "Antigravity", signal: new AbortController().signal })

describe("runAcp", () => {
  it("opens a session, sends the prompt and reports events", async () => {
    const events: LocalAgentEvent[] = []
    const result = await runAcp({ ...base(), env: { ...process.env, FAKE_ACP: "ok" }, mcp: { command: "underleaf", args: ["mcp", "serve"] }, prompt: "hi", emit: (event) => events.push(event) })
    expect(result).toMatchObject({ ok: true, text: "Looking. Done." })
    expect(events).toEqual([
      { type: "session", id: "s-underleaf" },
      { type: "text", text: "Looking. " },
      { type: "tool", id: "t1", name: "underleaf_apply", action: "insertMarkdown" },
      { type: "tool-result", id: "t1", ok: true },
      { type: "text", text: "Done." },
    ])
  })

  it("starts a fresh session when the old one can't be loaded", async () => {
    const events: LocalAgentEvent[] = []
    const result = await runAcp({ ...base(), env: { ...process.env, FAKE_ACP: "ok" }, resume: "old", prompt: "hi", emit: (event) => events.push(event) })
    expect(result.ok).toBe(true)
    expect(events[0]).toEqual({ type: "session", id: "s-none" })
  })

  it("says so when the agent is not signed in", async () => {
    const result = await runAcp({ ...base(), env: { ...process.env, FAKE_ACP: "signedout" } })
    expect(result).toMatchObject({ ok: false, signedOut: true })
  })

  it("reports a missing command", async () => {
    const result = await runAcp({ ...base(), command: [path.join(directory, "nope")], env: process.env, prompt: "hi" })
    expect(result.ok).toBe(false)
  })
})

describe("permissionOutcome", () => {
  const options = [{ optionId: "a", kind: "allow_once" }, { optionId: "r", kind: "reject_once" }]
  it("allows tool calls that are not commands or file changes", () => {
    expect(permissionOutcome({ options, toolCall: { kind: "other" } }, false)).toEqual({ outcome: "selected", optionId: "a" })
  })
  it("refuses commands, edits and everything when told to", () => {
    expect(permissionOutcome({ options, toolCall: { kind: "execute" } }, false)).toEqual({ outcome: "selected", optionId: "r" })
    expect(permissionOutcome({ options, toolCall: { kind: "other" } }, true)).toEqual({ outcome: "selected", optionId: "r" })
    expect(permissionOutcome({ options: [], toolCall: {} }, false)).toEqual({ outcome: "cancelled" })
  })
})
