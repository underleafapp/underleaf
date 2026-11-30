import { type LocalAgentEvent, type LocalAgentId, type LocalAgentRunRequest } from "@underleaf/contracts/agent/local-agent"

/** How the agent starts this CLI's MCP server: a command and its arguments. */
export interface McpServerCommand {
  command: string
  args: readonly string[]
}

const ERROR_TEXT_MAX = 500
const ACTION_TEXT_MAX = 120

/**
 * The agent's command line. The prompt goes on stdin, never in argv: both
 * CLIs take variadic flags that would swallow a trailing argument.
 *
 * Both are limited to the Underleaf MCP tools for this folder. Claude
 * loads only this MCP server and none of its built-in tools. Codex keeps its
 * read-only shell (it has no switch for that) and gets the Underleaf tools
 * pre-approved, since `codex exec` cannot ask the person.
 */
export function agentArguments(agent: LocalAgentId, options: { mcp: McpServerCommand; resume?: string; model?: string; effort?: string }): string[] {
  const model = modelArguments(agent, options.model, options.effort)
  if (agent === "claude") {
    const config = JSON.stringify({ mcpServers: { underleaf: { type: "stdio", command: options.mcp.command, args: options.mcp.args } } })
    return [
      "-p", "--output-format", "stream-json", "--verbose",
      "--mcp-config", config, "--strict-mcp-config",
      "--tools", "",
      "--allowedTools", "mcp__underleaf",
      ...model,
      ...(options.resume ? ["--resume", options.resume] : []),
    ]
  }
  // `codex exec resume` has no --sandbox or --cd: the sandbox is set as config and the folder is the process's.
  return [
    "exec", ...(options.resume ? ["resume"] : []),
    "--json", "--skip-git-repo-check",
    "-c", `sandbox_mode=${toml("read-only")}`,
    "-c", `mcp_servers.underleaf.command=${toml(options.mcp.command)}`,
    "-c", `mcp_servers.underleaf.args=[${options.mcp.args.map(toml).join(",")}]`,
    "-c", `mcp_servers.underleaf.default_tools_approval_mode=${toml("approve")}`,
    ...model,
    ...(options.resume ? [options.resume] : []),
    "-",
  ]
}

/** The picked model as flags (already checked against the agent's list by `pickModel`): Claude's `--model`, Codex's `model` and thinking effort. */
function modelArguments(agent: LocalAgentId, model: string | undefined, effort: string | undefined): string[] {
  if (agent === "claude") return model ? ["--model", model] : []
  return [
    ...(model ? ["-c", `model=${toml(model)}`] : []),
    ...(effort ? ["-c", `model_reasoning_effort=${toml(effort)}`] : []),
  ]
}

/**
 * The command line for a one-shot answer (inline AI): no tools, no MCP
 * servers, prompt on stdin, one JSON result (Claude) or event stream (Codex).
 */
export function completionArguments(agent: LocalAgentId): string[] {
  if (agent === "claude") return ["-p", "--output-format", "json", "--tools", "", "--strict-mcp-config"]
  return ["exec", "--json", "--skip-git-repo-check", "-c", `sandbox_mode=${toml("read-only")}`, "-"]
}

/** The final answer in a completion run's output; throws the agent's error. */
export function completionResult(agent: LocalAgentId, output: string, name: string): string {
  let answer: string | undefined
  let failure: string | undefined
  for (const line of output.split(/\r?\n/)) {
    let value: unknown
    try { value = JSON.parse(line) } catch { continue }
    if (!isRecord(value)) continue
    if (agent === "claude" && value.type === "result") {
      if (value.is_error === true) failure = typeof value.result === "string" && value.result.trim() ? value.result : `${name} stopped with an error.`
      else if (typeof value.result === "string") answer = value.result
    }
    if (agent === "codex") {
      if (value.type === "turn.failed") failure = isRecord(value.error) && typeof value.error.message === "string" ? value.error.message : `${name} stopped with an error.`
      const item = isRecord(value.item) ? value.item : undefined
      if (value.type === "item.completed" && item?.type === "agent_message" && typeof item.text === "string") answer = item.text
    }
  }
  if (failure) throw new Error(clip(failure, ERROR_TEXT_MAX))
  if (answer === undefined) throw new Error(`${name} returned no answer.`)
  return answer
}

/** A TOML basic string. JSON's escapes (`\"`, `\\`, `\uXXXX`) are all valid TOML. */
function toml(value: string): string {
  return JSON.stringify(value)
}

/**
 * The message sent to the agent. The first turn of a conversation says where
 * it is working; every turn carries what the person had selected.
 */
export function agentPrompt(request: Pick<LocalAgentRunRequest, "prompt" | "selection" | "resume">, file: string): string {
  const parts: string[] = []
  if (!request.resume) {
    parts.push([
      "You are working inside the Underleaf editor. The person has this document open and watches it as you work:",
      JSON.stringify({ kind: "local", path: file }),
      "Read and change it only with the Underleaf MCP tools (read it with document_read, format \"compact\", before changing it). Work on this document unless the person names another one, and do not create other files.",
      "Each write shows up in the person's editor straight away, so do not hand out editor or preview links and do not run `underleaf open` or `underleaf preview`.",
      "Reply briefly: say what you changed, or answer the question.",
    ].join("\n"))
  }
  const selection = request.selection
  if (selection && (selection.text.trim() || selection.blockIds.length > 0)) {
    const blocks = selection.blockIds.length > 0 ? ` (in ${selection.blockIds.map(id => `{#${id}}`).join(", ")})` : ""
    const quoted = selection.text.trim() ? `\n${selection.text.trim().split("\n").map(line => `> ${line}`).join("\n")}` : ""
    parts.push(`The person has selected this${blocks}:${quoted}`)
  }
  parts.push(request.prompt)
  return parts.join("\n\n")
}

/** Turns one line of an agent's JSON output into editor events. */
export type AgentLineParser = (line: string) => LocalAgentEvent[]

export function agentLineParser(agent: LocalAgentId): AgentLineParser {
  const parse = agent === "claude" ? claudeEvents : codexEvents
  return (line) => {
    let value: unknown
    try { value = JSON.parse(line) } catch { return [] }
    return isRecord(value) ? parse(value) : []
  }
}

/** `claude -p --output-format stream-json --verbose` */
function claudeEvents(event: Record<string, unknown>): LocalAgentEvent[] {
  if (event.type === "system" && event.subtype === "init" && typeof event.session_id === "string") return [{ type: "session", id: event.session_id }]
  if (event.type === "result") {
    if (event.is_error !== true) return [{ type: "done", ok: true }]
    const errors = Array.isArray(event.errors) ? event.errors.filter((entry): entry is string => typeof entry === "string") : []
    const detail = typeof event.result === "string" && event.result.trim() ? event.result : errors[0] ?? `Claude stopped (${String(event.subtype ?? "error")}).`
    return [{ type: "done", ok: false, error: clip(detail, ERROR_TEXT_MAX) }]
  }
  if (event.type !== "assistant" && event.type !== "user") return []
  const message = isRecord(event.message) ? event.message : undefined
  const content = Array.isArray(message?.content) ? message.content.filter(isRecord) : []
  const events: LocalAgentEvent[] = []
  for (const block of content) {
    if (event.type === "assistant" && block.type === "text" && typeof block.text === "string" && block.text.trim()) {
      events.push({ type: "text", text: block.text })
    } else if (event.type === "assistant" && block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string") {
      const action = isRecord(block.input) ? block.input.action : undefined
      events.push({ type: "tool", id: block.id, name: block.name.replace(/^mcp__underleaf__/, ""), ...(typeof action === "string" ? { action: clip(action, ACTION_TEXT_MAX) } : {}) })
    } else if (event.type === "user" && block.type === "tool_result" && typeof block.tool_use_id === "string") {
      const ok = block.is_error !== true
      events.push({ type: "tool-result", id: block.tool_use_id, ok, ...(ok ? {} : { error: clip(resultText(block.content), ERROR_TEXT_MAX) }) })
    }
  }
  return events
}

/** `codex exec --json` */
function codexEvents(event: Record<string, unknown>): LocalAgentEvent[] {
  if (event.type === "thread.started" && typeof event.thread_id === "string") return [{ type: "session", id: event.thread_id }]
  if (event.type === "turn.completed") return [{ type: "done", ok: true }]
  if (event.type === "turn.failed") {
    const error = isRecord(event.error) && typeof event.error.message === "string" ? event.error.message : "Codex stopped with an error."
    return [{ type: "done", ok: false, error: clip(error, ERROR_TEXT_MAX) }]
  }
  if (event.type !== "item.started" && event.type !== "item.completed") return []
  const item = isRecord(event.item) ? event.item : undefined
  if (!item || typeof item.id !== "string") return []
  if (item.type === "agent_message") {
    return event.type === "item.completed" && typeof item.text === "string" && item.text.trim() ? [{ type: "text", text: item.text }] : []
  }
  const tool = codexTool(item)
  if (!tool) return []
  if (event.type === "item.started") return [{ type: "tool", id: item.id, ...tool }]
  const error = isRecord(item.error) && typeof item.error.message === "string" ? item.error.message : undefined
  const ok = item.status !== "failed" && !error && (typeof item.exit_code !== "number" || item.exit_code === 0)
  return [{ type: "tool-result", id: item.id, ok, ...(ok ? {} : { error: clip(error ?? "The step failed.", ERROR_TEXT_MAX) }) }]
}

function codexTool(item: Record<string, unknown>): { name: string; action?: string } | undefined {
  if (item.type === "mcp_tool_call" && typeof item.tool === "string") {
    const action = isRecord(item.arguments) ? item.arguments.action : undefined
    return { name: item.tool, ...(typeof action === "string" ? { action: clip(action, ACTION_TEXT_MAX) } : {}) }
  }
  if (item.type === "command_execution") return { name: "shell", ...(typeof item.command === "string" ? { action: clip(item.command, ACTION_TEXT_MAX) } : {}) }
  if (item.type === "web_search") return { name: "web_search", ...(typeof item.query === "string" ? { action: clip(item.query, ACTION_TEXT_MAX) } : {}) }
  if (item.type === "file_change") return { name: "file_change" }
  return undefined
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return "The tool call failed."
  const text = content.filter(isRecord).map(part => typeof part.text === "string" ? part.text : "").join("\n").trim()
  return text || "The tool call failed."
}

function clip(text: string, max: number): string {
  const single = text.trim()
  return single.length <= max ? single : `${single.slice(0, max - 1)}…`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
