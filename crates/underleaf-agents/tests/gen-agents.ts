// Records the agent command lines, prompts, line parsers and install plans from the TypeScript source:
//   bun crates/underleaf-agents/tests/gen-agents.ts
import { writeFileSync } from "node:fs"
import { agentArguments, agentLineParser, agentPrompt, completionArguments, completionResult } from "../../../packages/runtime-node/src/agent-host/agent-commands"
import { claudeModelName, claudeVersions, pickModel } from "../../../packages/runtime-node/src/agent-host/agent-models"
import { installCommands, linksIn, loginCommand } from "../../../packages/runtime-node/src/agent-host/agent-setup"
import { permissionOutcome } from "../../../packages/runtime-node/src/agent-host/acp"

const mcp = { command: "/app/underleaf-mcp", args: ["--root", "/lib"] }
const argumentCases = [
  { agent: "claude", mcp }, { agent: "claude", mcp, resume: "abc-123", model: "opus" },
  { agent: "codex", mcp }, { agent: "codex", mcp, resume: "thr_1", model: "gpt-5", effort: "high" },
]
const promptCases = [
  { request: { prompt: "Fix the intro" }, file: "/lib/a.underleaf" },
  { request: { prompt: "Shorter", resume: "x" }, file: "/lib/a.underleaf" },
  { request: { prompt: "Rewrite this", selection: { text: "Hello\nworld", blockIds: ["b1", "b2"] } }, file: "/lib/a.underleaf" },
  { request: { prompt: "Only blocks", selection: { text: " ", blockIds: ["b1"] } }, file: "/lib/a.underleaf" },
]
const claudeLines = [
  { type: "system", subtype: "init", session_id: "s1" },
  { type: "assistant", message: { content: [{ type: "text", text: "Done." }, { type: "tool_use", id: "t1", name: "mcp__underleaf__underleaf_apply", input: { action: "operations" } }] } },
  { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: [{ type: "text", text: "bad input" }] }] } },
  { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", content: "ok" }] } },
  { type: "result", is_error: false },
  { type: "result", is_error: true, subtype: "error_max_turns" },
  { type: "result", is_error: true, result: "Not logged in" },
]
const codexLines = [
  { type: "thread.started", thread_id: "th1" },
  { type: "item.started", item: { id: "i1", type: "mcp_tool_call", tool: "underleaf_read", arguments: { action: "document_read" } } },
  { type: "item.completed", item: { id: "i1", type: "mcp_tool_call", tool: "underleaf_read", status: "completed" } },
  { type: "item.completed", item: { id: "i2", type: "command_execution", command: "ls", exit_code: 1 } },
  { type: "item.completed", item: { id: "i3", type: "agent_message", text: "All set" } },
  { type: "turn.completed" },
  { type: "turn.failed", error: { message: "rate limited" } },
]
const completions = [
  { agent: "claude", output: '{"type":"result","result":"Hi there"}\n' },
  { agent: "claude", output: '{"type":"result","is_error":true,"result":"boom"}\n' },
  { agent: "codex", output: '{"type":"item.completed","item":{"type":"agent_message","text":"A"}}\n{"type":"turn.completed"}\n' },
  { agent: "codex", output: '{"type":"turn.failed","error":{"message":"nope"}}\n' },
  { agent: "codex", output: "" },
]
const models = [
  { id: "default", label: "Default", description: "", efforts: [{ id: "default", label: "Default", description: "" }, { id: "low", label: "Low", description: "" }] },
  { id: "gpt-5", label: "GPT-5", description: "", efforts: [{ id: "default", label: "Default", description: "" }, { id: "high", label: "High", description: "" }] },
]
const out = {
  arguments: argumentCases.map((input) => ({ input, output: agentArguments(input.agent as "claude" | "codex", input) })),
  completionArguments: ["claude", "codex"].map((agent) => ({ agent, output: completionArguments(agent as "claude" | "codex") })),
  prompts: promptCases.map((input) => ({ input, output: agentPrompt(input.request as never, input.file) })),
  claude: claudeLines.map((line) => ({ line: JSON.stringify(line), events: agentLineParser("claude")(JSON.stringify(line)) })),
  codex: codexLines.map((line) => ({ line: JSON.stringify(line), events: agentLineParser("codex")(JSON.stringify(line)) })),
  garbage: agentLineParser("claude")("not json"),
  completions: completions.map((input) => {
    try { return { input, output: completionResult(input.agent as "claude" | "codex", input.output, "Agent") } } catch (error) { return { input, error: (error as Error).message } }
  }),
  claudeModelNames: ["claude-opus-4-1", "claude-haiku-5-5", "claude-sonnet-4-5[1m]", "gpt-5"].map((id) => ({ id, name: claudeModelName(id) ?? null })),
  claudeVersions: claudeVersions({ additionalModelCostsCache: { "claude-opus-4-1": {}, "claude-opus-5": {}, "claude-sonnet-4-5": {} }, additionalModelOptionsCache: [{ value: "claude-haiku-5-5" }] }),
  picks: [["gpt-5", "high"], ["gpt-5", "nope"], ["default", "low"], [undefined, undefined], ["missing", "high"]].map(([model, effort]) => ({ model, effort, output: pickModel(models, model as string | undefined, effort as string | undefined) })),
  models,
  install: ["claude", "codex", "antigravity"].flatMap((agent) => ["linux", "win32"].map((platform) => ({
    agent, platform,
    withHelpers: installCommands(agent as "claude", platform as NodeJS.Platform, { HOME: "/home/p" }, (c) => `/bin/${c}`),
    withoutHelpers: installCommands(agent as "claude", platform as NodeJS.Platform, { HOME: "/home/p" }, () => undefined),
  }))),
  login: ["claude", "codex", "antigravity"].map((agent) => ({ agent, output: loginCommand(agent as "claude", "/bin/x") })),
  links: ["Open https://claude.ai/login?x=1, then wait.", "no link", "a https://a.b/c). and https://d.e"].map((line) => ({ line, output: linksIn(line) })),
  permissions: [
    { params: { options: [{ kind: "allow_once", optionId: "a" }, { kind: "reject_once", optionId: "r" }], toolCall: { kind: "other" } }, deny: false },
    { params: { options: [{ kind: "allow_once", optionId: "a" }, { kind: "reject_once", optionId: "r" }], toolCall: { kind: "execute" } }, deny: false },
    { params: { options: [{ kind: "allow_always", optionId: "aa" }], toolCall: {} }, deny: true },
    { params: { options: [] }, deny: false },
  ].map((input) => ({ input, output: permissionOutcome(input.params, input.deny) })),
}
writeFileSync(new URL("agents.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
console.log("recorded")
