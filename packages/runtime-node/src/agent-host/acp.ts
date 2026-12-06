import { spawn, type ChildProcessByStdio } from "node:child_process"
import { createInterface } from "node:readline"
import type { Readable, Writable } from "node:stream"
import type { LocalAgentEvent } from "@underleaf/contracts/agent/local-agent"
import type { McpServerCommand } from "./agent-commands"

/**
 * A small Agent Client Protocol client (https://agentclientprotocol.com):
 * JSON-RPC, one message per line, over the stdin and stdout of an agent that
 * runs as `<command> acp`. Antigravity's CLI (`agy acp`) speaks it. One run is
 * one process: initialize, open or resume a session, send the prompt, report
 * what the agent does as editor events, and exit.
 *
 * The client offers the agent no files or terminal of its own: the agent edits
 * only through the Underleaf MCP server it is given. It still asks permission
 * for some steps, which are answered here (`permissionOutcome`).
 */

const PROTOCOL_VERSION = 1
const ERROR_TEXT_MAX = 500
const KILL_GRACE_MS = 5_000
const STDERR_TAIL = 8 * 1024
/** The JSON-RPC code an ACP agent answers with when it has no credentials. */
const AUTH_REQUIRED = -32000

export class AcpSignInRequiredError extends Error {
  constructor(name: string) {
    super(`${name} is not signed in. Sign in from Underleaf's setup, or run \`agy acp --login\`, then try again.`)
    this.name = "AcpSignInRequiredError"
  }
}

export interface AcpRunOptions {
  /** The program and its leading arguments (before `acp`). */
  command: readonly [string, ...string[]]
  /** Extra arguments after `acp`. */
  args?: readonly string[]
  cwd: string
  env: NodeJS.ProcessEnv
  /** Shown in errors: "Antigravity". */
  name: string
  /** The Underleaf MCP server the agent may use; left out, the agent gets none. */
  mcp?: McpServerCommand
  /** An earlier session id to continue. */
  resume?: string
  /** What to ask. Left out, the run only opens a session and stops (a sign-in check). */
  prompt?: string
  /** Answer permission requests with "reject" (a one-shot answer has no tools to allow). */
  denyAll?: boolean
  emit?: (event: LocalAgentEvent) => void
  signal: AbortSignal
}

export interface AcpRunResult {
  ok: boolean
  cancelled?: boolean
  error?: string
  /** The agent said it has no credentials. */
  signedOut?: boolean
  /** The full text the agent answered with (for one-shot completions). */
  text: string
}

interface Pending {
  resolve(value: unknown): void
  reject(error: AcpRpcError): void
}

class AcpRpcError extends Error {
  constructor(message: string, readonly code: number | undefined) {
    super(message)
  }
}

export async function runAcp(options: AcpRunOptions): Promise<AcpRunResult> {
  const emit = options.emit ?? (() => undefined)
  const [program, ...prefix] = options.command
  let child: ChildProcessByStdio<Writable, Readable, Readable>
  try {
    child = spawn(program, [...prefix, "acp", ...(options.args ?? [])], { cwd: options.cwd, env: options.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
  } catch (error) {
    return { ok: false, text: "", error: `${options.name} could not be started: ${error instanceof Error ? error.message : String(error)}` }
  }

  let stderr = ""
  child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString("utf8")).slice(-STDERR_TAIL) })
  child.stdin.on("error", () => undefined)

  let nextId = 1
  const pending = new Map<number, Pending>()
  const send = (message: Record<string, unknown>) => { if (!child.stdin.destroyed) child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`) }
  const request = (method: string, params: unknown) => new Promise<unknown>((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    send({ id, method, params })
  })

  // What the agent has said since its last tool call; sent as one `text` event.
  let message = ""
  let answer = ""
  let replaying = false
  const flush = () => {
    if (message.trim()) { emit({ type: "text", text: message }); answer += message }
    message = ""
  }
  const toolNames = new Map<string, true>()

  const onUpdate = (update: Record<string, unknown>) => {
    if (replaying) return
    const kind = update.sessionUpdate
    if (kind === "agent_message_chunk") {
      const content = isRecord(update.content) ? update.content : undefined
      if (content?.type === "text" && typeof content.text === "string") message += content.text
    } else if (kind === "tool_call" && typeof update.toolCallId === "string") {
      flush()
      toolNames.set(update.toolCallId, true)
      const input = isRecord(update.rawInput) ? update.rawInput : undefined
      const action = typeof input?.action === "string" ? clip(input.action, 120) : undefined
      emit({ type: "tool", id: update.toolCallId, name: toolName(update), ...(action ? { action } : {}) })
      // A call can arrive already finished.
      if (update.status === "completed" || update.status === "failed") emit(toolResult(update.toolCallId, update))
    } else if (kind === "tool_call_update" && typeof update.toolCallId === "string") {
      if (update.status === "completed" || update.status === "failed") {
        if (!toolNames.has(update.toolCallId)) { flush(); emit({ type: "tool", id: update.toolCallId, name: toolName(update) }) }
        emit(toolResult(update.toolCallId, update))
      }
    }
  }

  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  lines.on("line", (line) => {
    let value: unknown
    try { value = JSON.parse(line) } catch { return }
    if (!isRecord(value)) return
    const id = value.id
    if (typeof value.method === "string") {
      const params = isRecord(value.params) ? value.params : {}
      if (id === undefined) {
        if (value.method === "session/update" && isRecord(params.update)) onUpdate(params.update)
        return
      }
      if (value.method === "session/request_permission") {
        send({ id, result: { outcome: permissionOutcome(params, options.denyAll === true) } })
      } else {
        send({ id, error: { code: -32601, message: `${value.method} is not supported by this client` } })
      }
      return
    }
    if (typeof id !== "number") return
    const waiting = pending.get(id)
    if (!waiting) return
    pending.delete(id)
    if (isRecord(value.error)) {
      waiting.reject(new AcpRpcError(typeof value.error.message === "string" ? value.error.message : "The agent reported an error.", typeof value.error.code === "number" ? value.error.code : undefined))
    } else {
      waiting.resolve(value.result)
    }
  })

  const exited = new Promise<{ code: number | null; error?: Error }>((resolveExit) => {
    child.once("error", (error) => resolveExit({ code: null, error }))
    child.once("close", (code) => resolveExit({ code }))
  })
  // If the process dies mid-request, fail whatever is waiting on it.
  void exited.then(({ code, error }) => {
    const detail = error ? error.message : stderr.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? `${options.name} exited with status ${code ?? "unknown"}.`
    for (const waiting of pending.values()) waiting.reject(new AcpRpcError(detail, undefined))
    pending.clear()
  })

  let killTimer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    child.kill("SIGTERM")
    killTimer = setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS)
    killTimer.unref?.()
  }
  let sessionId: string | undefined
  const cancel = () => {
    if (sessionId) send({ method: "session/cancel", params: { sessionId } })
    // A well-behaved agent ends the turn; one that does not is stopped.
    setTimeout(stop, 2_000).unref?.()
  }
  if (options.signal.aborted) stop()
  else options.signal.addEventListener("abort", cancel, { once: true })

  let result: AcpRunResult
  try {
    const mcpServers = options.mcp ? [{ name: "underleaf", command: options.mcp.command, args: [...options.mcp.args], env: [] }] : []
    const initialized = await request("initialize", { protocolVersion: PROTOCOL_VERSION, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "underleaf", version: "1" } })
    const canLoad = isRecord(initialized) && isRecord(initialized.agentCapabilities) && initialized.agentCapabilities.loadSession === true
    if (options.resume && canLoad) {
      replaying = true
      try {
        await request("session/load", { sessionId: options.resume, cwd: options.cwd, mcpServers })
        sessionId = options.resume
      } catch (error) {
        if (error instanceof AcpRpcError && error.code === AUTH_REQUIRED) throw error
        // The conversation is gone (a new install, a cleared history): start a fresh one.
      } finally {
        replaying = false
      }
    }
    if (!sessionId) {
      const created = await request("session/new", { cwd: options.cwd, mcpServers })
      if (!isRecord(created) || typeof created.sessionId !== "string") throw new AcpRpcError(`${options.name} did not open a session.`, undefined)
      sessionId = created.sessionId
    }
    emit({ type: "session", id: sessionId })
    if (options.prompt === undefined) {
      result = { ok: true, text: "" }
    } else {
      const done = await request("session/prompt", { sessionId, prompt: [{ type: "text", text: options.prompt }] })
      flush()
      const reason = isRecord(done) ? done.stopReason : undefined
      result = reason === "cancelled" || options.signal.aborted ? { ok: false, cancelled: true, text: answer }
        : reason === "refusal" ? { ok: false, error: `${options.name} declined the request.`, text: answer }
        : { ok: true, text: answer }
    }
  } catch (error) {
    flush()
    if (options.signal.aborted) result = { ok: false, cancelled: true, text: answer }
    else if (error instanceof AcpRpcError && error.code === AUTH_REQUIRED) result = { ok: false, signedOut: true, error: new AcpSignInRequiredError(options.name).message, text: answer }
    else result = { ok: false, error: clip(error instanceof Error ? error.message : String(error), ERROR_TEXT_MAX), text: answer }
  }

  options.signal.removeEventListener("abort", cancel)
  child.stdin.end()
  const closing = setTimeout(stop, 1_000)
  closing.unref?.()
  await exited
  clearTimeout(closing)
  clearTimeout(killTimer)
  return result
}

/** The answer to a `session/request_permission`: allow the Underleaf tools, refuse commands and file changes. */
export function permissionOutcome(params: Record<string, unknown>, denyAll: boolean): { outcome: "selected"; optionId: string } | { outcome: "cancelled" } {
  const options = Array.isArray(params.options) ? params.options.filter(isRecord) : []
  const toolCall = isRecord(params.toolCall) ? params.toolCall : {}
  const risky = toolCall.kind === "execute" || toolCall.kind === "edit" || toolCall.kind === "delete" || toolCall.kind === "move"
  const wanted = denyAll || risky ? ["reject_once", "reject_always"] : ["allow_once", "allow_always"]
  for (const kind of wanted) {
    const option = options.find((candidate) => candidate.kind === kind && typeof candidate.optionId === "string")
    if (option) return { outcome: "selected", optionId: option.optionId as string }
  }
  return { outcome: "cancelled" }
}

/**
 * Normalize an ACP tool call to the names the other agents report. The
 * title is free text ("Run mcp_underleaf_underleaf_read", "File Untitled
 * 22.pdf"), so the Underleaf tool is picked out of it and everything else is
 * named by its kind, never by the title.
 */
function toolName(update: Record<string, unknown>): string {
  const title = typeof update.title === "string" ? update.title : ""
  const underleaf = /underleaf[_:.\-\s]+(read|apply|render|asset|document|import|template|history|job)\b/i.exec(title)
  if (underleaf) return `underleaf_${underleaf[1]!.toLowerCase()}`
  switch (update.kind) {
    case "execute": return "shell"
    case "edit":
    case "delete":
    case "move": return "file_change"
    case "read": return "file_read"
    case "search":
    case "fetch": return "web_search"
    default: return "step"
  }
}

function toolResult(id: string, update: Record<string, unknown>): LocalAgentEvent {
  const ok = update.status !== "failed"
  return { type: "tool-result", id, ok, ...(ok ? {} : { error: "The step failed." }) }
}

function clip(text: string, max: number): string {
  const single = text.trim()
  return single.length <= max ? single : `${single.slice(0, max - 1)}…`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
