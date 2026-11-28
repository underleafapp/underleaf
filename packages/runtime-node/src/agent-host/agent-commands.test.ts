import { describe, expect, it } from "vitest"
import { agentArguments, agentLineParser, agentPrompt } from "./agent-commands"

const mcp = { command: "/usr/local/bin/underleaf", args: ["mcp", "serve", "--root", "/work/My \"Papers\"", "--no-editor"] }
const file = "/work/My \"Papers\"/report.underleaf"

describe("agentArguments", () => {
  it("gives Claude Code only the Underleaf MCP server and no built-in tools", () => {
    const args = agentArguments("claude", { mcp })
    expect(args.slice(0, 4)).toEqual(["-p", "--output-format", "stream-json", "--verbose"])
    const config = JSON.parse(args[args.indexOf("--mcp-config") + 1]!)
    expect(config.mcpServers.underleaf).toEqual({ type: "stdio", ...mcp })
    expect(args).toContain("--strict-mcp-config")
    expect(args[args.indexOf("--tools") + 1]).toBe("")
    expect(args[args.indexOf("--allowedTools") + 1]).toBe("mcp__underleaf")
    expect(args).not.toContain("--resume")
    expect(agentArguments("claude", { mcp, resume: "abc-123" }).slice(-2)).toEqual(["--resume", "abc-123"])
  })

  it("runs Codex read-only with the Underleaf tools pre-approved and the prompt on stdin", () => {
    const args = agentArguments("codex", { mcp })
    expect(args.slice(0, 3)).toEqual(["exec", "--json", "--skip-git-repo-check"])
    const config = args.filter((_, index) => args[index - 1] === "-c")
    expect(config).toEqual([
      "sandbox_mode=\"read-only\"",
      "mcp_servers.underleaf.command=\"/usr/local/bin/underleaf\"",
      "mcp_servers.underleaf.args=[\"mcp\",\"serve\",\"--root\",\"/work/My \\\"Papers\\\"\",\"--no-editor\"]",
      "mcp_servers.underleaf.default_tools_approval_mode=\"approve\"",
    ])
    expect(args.at(-1)).toBe("-")
    const resumed = agentArguments("codex", { mcp, resume: "thread-1" })
    expect(resumed.slice(0, 2)).toEqual(["exec", "resume"])
    expect(resumed.slice(-2)).toEqual(["thread-1", "-"])
  })
})

describe("agentArguments with a model", () => {
  it("passes Claude Code's model alias before --resume", () => {
    const args = agentArguments("claude", { mcp, model: "opus", resume: "abc-123" })
    expect(args.slice(-4)).toEqual(["--model", "opus", "--resume", "abc-123"])
    expect(agentArguments("claude", { mcp, model: "default" })).not.toContain("--model")
  })

  it("passes Codex's thinking effort as config, also on a resumed run", () => {
    const args = agentArguments("codex", { mcp, model: "high", resume: "thread-1" })
    expect(args[args.indexOf("model_reasoning_effort=\"high\"") - 1]).toBe("-c")
    expect(args.slice(-2)).toEqual(["thread-1", "-"])
  })

  it("ignores a model the agent does not offer", () => {
    expect(agentArguments("claude", { mcp, model: "high" })).not.toContain("--model")
    expect(agentArguments("codex", { mcp, model: "opus" }).join(" ")).not.toContain("model_reasoning_effort")
  })
})

describe("agentPrompt", () => {
  it("names the open file on the first turn and quotes the selection", () => {
    const prompt = agentPrompt({ prompt: "Tighten this.", selection: { text: "First line\nSecond line", blockIds: ["p1", "p2"] } }, file)
    expect(prompt).toContain(JSON.stringify({ kind: "local", path: file }))
    expect(prompt).toContain("The person has selected this (in {#p1}, {#p2}):\n> First line\n> Second line")
    expect(prompt.endsWith("Tighten this.")).toBe(true)
  })

  it("leaves the instructions out of a resumed turn", () => {
    expect(agentPrompt({ prompt: "And the title?", resume: "s1" }, file)).toBe("And the title?")
  })
})

describe("agentLineParser", () => {
  it("reads Claude Code's stream", () => {
    const parse = agentLineParser("claude")
    expect(parse(JSON.stringify({ type: "system", subtype: "init", session_id: "s1", tools: [] }))).toEqual([{ type: "session", id: "s1" }])
    expect(parse(JSON.stringify({ type: "assistant", message: { content: [
      { type: "thinking", thinking: "…" },
      { type: "text", text: "Reading it." },
      { type: "tool_use", id: "t1", name: "mcp__underleaf__underleaf_apply", input: { action: "operations" } },
    ] } }))).toEqual([{ type: "text", text: "Reading it." }, { type: "tool", id: "t1", name: "underleaf_apply", action: "operations" }])
    expect(parse(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: [{ type: "text", text: "STALE_REVISION" }] }] } })))
      .toEqual([{ type: "tool-result", id: "t1", ok: false, error: "STALE_REVISION" }])
    expect(parse(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Done." }))).toEqual([{ type: "done", ok: true }])
    expect(parse(JSON.stringify({ type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login" })))
      .toEqual([{ type: "done", ok: false, error: "Not logged in · Please run /login" }])
    expect(parse("not json")).toEqual([])
    expect(parse(JSON.stringify({ type: "rate_limit_event" }))).toEqual([])
  })

  it("reads Codex's stream", () => {
    const parse = agentLineParser("codex")
    expect(parse(JSON.stringify({ type: "thread.started", thread_id: "th1" }))).toEqual([{ type: "session", id: "th1" }])
    const call = { id: "item_1", type: "mcp_tool_call", server: "underleaf", tool: "underleaf_read", arguments: { action: "document_read" } }
    expect(parse(JSON.stringify({ type: "item.started", item: { ...call, status: "in_progress" } }))).toEqual([{ type: "tool", id: "item_1", name: "underleaf_read", action: "document_read" }])
    expect(parse(JSON.stringify({ type: "item.completed", item: { ...call, status: "completed", error: null } }))).toEqual([{ type: "tool-result", id: "item_1", ok: true }])
    expect(parse(JSON.stringify({ type: "item.completed", item: { ...call, status: "failed", error: { message: "user cancelled MCP tool call" } } })))
      .toEqual([{ type: "tool-result", id: "item_1", ok: false, error: "user cancelled MCP tool call" }])
    expect(parse(JSON.stringify({ type: "item.started", item: { id: "item_2", type: "command_execution", command: "cat SKILL.md", status: "in_progress" } })))
      .toEqual([{ type: "tool", id: "item_2", name: "shell", action: "cat SKILL.md" }])
    expect(parse(JSON.stringify({ type: "item.completed", item: { id: "item_2", type: "command_execution", exit_code: 1, status: "completed" } })))
      .toEqual([{ type: "tool-result", id: "item_2", ok: false, error: "The step failed." }])
    expect(parse(JSON.stringify({ type: "item.completed", item: { id: "item_3", type: "agent_message", text: "Added it." } }))).toEqual([{ type: "text", text: "Added it." }])
    expect(parse(JSON.stringify({ type: "item.completed", item: { id: "item_4", type: "reasoning", text: "…" } }))).toEqual([])
    expect(parse(JSON.stringify({ type: "turn.completed", usage: {} }))).toEqual([{ type: "done", ok: true }])
    expect(parse(JSON.stringify({ type: "turn.failed", error: { message: "Quota exceeded" } }))).toEqual([{ type: "done", ok: false, error: "Quota exceeded" }])
  })
})
