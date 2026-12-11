#!/usr/bin/env node
// Drives `agy acp` (Agent Client Protocol, JSON-RPC over stdio) for one prompt.
//   node acp-run.mjs <workspace> <prompt-file> <transcript.jsonl> [model-substring]
// Reads and edits are allowed; any permission request for a command, delete or
// move is refused, so nothing runs or builds. Every message is logged.
import { spawn } from "node:child_process"
import { appendFileSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve, sep } from "node:path"

const [cwd, promptFile, logFile, wantModel] = process.argv.slice(2)
const prompt = readFileSync(promptFile, "utf8")
writeFileSync(logFile, "")
const log = (dir, msg) => appendFileSync(logFile, JSON.stringify({ t: Date.now(), dir, msg }) + "\n")

const agent = spawn(process.env.AGY || "agy", ["acp"], { cwd, stdio: ["pipe", "pipe", "pipe"] })
agent.stderr.on("data", (d) => log("stderr", String(d)))
let nextId = 1
let refused = false
const pending = new Map()
const send = (msg) => { log("out", msg); agent.stdin.write(JSON.stringify(msg) + "\n") }
const request = (method, params) => new Promise((resolve, reject) => {
  const id = nextId++
  pending.set(id, { resolve, reject })
  send({ jsonrpc: "2.0", id, method, params })
})
// Only reads, searches and edits inside the run's own folder are approved.
const SAFE = new Set(["read", "search", "edit"])
const real = (p) => existsSync(p) ? realpathSync(p) : join(real(dirname(p)), basename(p))
const root = real(resolve(cwd))
const inside = (p) => { const r = real(resolve(root, p)); return r === root || r.startsWith(root + sep) }
const pathsOf = (v, key = "") => typeof v === "string"
  ? (/path|file|dir|uri/i.test(key) && !/content|summary|description|instruction/i.test(key) ? [v.replace(/^file:\/\//, "")] : [])
  : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => pathsOf(x, Array.isArray(v) ? key : k)) : []
const allowed = (call) => {
  if (!SAFE.has(call?.kind)) return false
  const paths = pathsOf({ rawInput: call.rawInput, locations: call.locations })
  return (call.kind !== "edit" || paths.length > 0) && paths.every(inside)
}
let buf = ""
agent.stdout.on("data", (chunk) => {
  buf += chunk
  let i
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
    if (!line) continue
    let msg
    try { msg = JSON.parse(line) } catch { log("junk", line); continue }
    log("in", msg)
    if (msg.id !== undefined && !msg.method) {
      const p = pending.get(msg.id); pending.delete(msg.id)
      if (p) msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result)
    } else if (msg.method === "session/request_permission") {
      const opts = msg.params?.options ?? []
      const ok = allowed(msg.params?.toolCall)
      if (!ok) refused = true
      const want = !ok ? ["reject_once", "reject_always"] : ["allow_once", "allow_always"]
      const opt = want.map((k) => opts.find((o) => o.kind === k)).find(Boolean)
      send({ jsonrpc: "2.0", id: msg.id, result: { outcome: opt ? { outcome: "selected", optionId: opt.optionId } : { outcome: "cancelled" } } })
    } else if (msg.id !== undefined && msg.method) {
      send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "not supported by this client" } })
    }
  }
})

const timer = setTimeout(() => { log("timeout", "40 min"); agent.kill("SIGTERM"); process.exit(3) }, 40 * 60 * 1000)
try {
  await request("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } })
  const session = await request("session/new", { cwd, mcpServers: [] })
  const model = (session.configOptions ?? []).find((o) => o.category === "model" || o.id === "model")
  if (model && wantModel) {
    const values = (model.options ?? []).flatMap((o) => o.options ?? [o])
    const pick = values.find((v) => String(v.value ?? v.id).includes(wantModel) || String(v.name).includes(wantModel))
    if (pick) await request("session/set_config_option", { sessionId: session.sessionId, configId: model.id, value: pick.value ?? pick.id })
  }
  let result = await request("session/prompt", { sessionId: session.sessionId, prompt: [{ type: "text", text: prompt }] })
  // A refused action ends agy's turn; tell it to carry on without it (at most 20 times).
  for (let n = 0; refused && n < 20; n++) {
    refused = false
    log("nudge", n + 1)
    result = await request("session/prompt", { sessionId: session.sessionId, prompt: [{ type: "text", text: "That action is not available in this session. Continue the task without it, using only your file reading and editing tools inside the workspace." }] })
  }
  log("done", result)
  // agy reports an exhausted quota as an ordinary reply; count it as a failed run.
  if (/quota (reached|exceeded)|Individual quota/i.test(readFileSync(logFile, "utf8"))) { log("error", "quota"); clearTimeout(timer); agent.kill("SIGTERM"); process.exit(4) }
  clearTimeout(timer); agent.kill("SIGTERM"); process.exit(0)
} catch (e) {
  log("error", String(e)); clearTimeout(timer); agent.kill("SIGTERM"); process.exit(2)
}
