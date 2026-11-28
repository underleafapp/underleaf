import { describe, expect, it } from "vitest"
import { InlineAiError, runInlineAi, sanitizeMathResult, sanitizeMermaidResult } from "./inline-ai"
import { completionArguments, completionResult } from "./agent-commands"

const never = new AbortController().signal
const answers = (...replies: string[]) => {
  const prompts: string[] = []
  return { prompts, complete: async (prompt: string) => { prompts.push(prompt); return replies.shift() ?? "" } }
}

describe("inline AI", () => {
  it("rewrites text with the action's instructions and the content", async () => {
    const agent = answers("  Clearer.  ")
    expect(await runInlineAi({ text: "Muddled.", action: "rewrite" }, agent.complete, never)).toEqual({ result: "Clearer." })
    expect(agent.prompts[0]).toContain("Rewrite the following text")
    expect(agent.prompts[0]).toContain("<content>\nMuddled.\n</content>")
  })

  it("uses a custom prompt, with or without content", async () => {
    const agent = answers("graph TD; A-->B", "x")
    expect((await runInlineAi({ action: "custom", prompt: "A two-node flowchart", context: "mermaid" }, agent.complete, never)).result).toBe("graph TD; A-->B")
    expect(agent.prompts[0]).toContain("A two-node flowchart")
    await expect(runInlineAi({ action: "custom" }, agent.complete, never)).rejects.toBeInstanceOf(InlineAiError)
  })

  it("rejects unknown actions and missing text", async () => {
    const agent = answers()
    await expect(runInlineAi({ text: "x", action: "explode" }, agent.complete, never)).rejects.toMatchObject({ status: 400 })
    await expect(runInlineAi({ text: " ", action: "grammar" }, agent.complete, never)).rejects.toMatchObject({ status: 400 })
    expect(agent.prompts).toEqual([])
  })

  it("retries a table answer that is not valid JSON once, then gives up", async () => {
    const table = JSON.stringify({ headers: ["A"], rows: [["1"]] })
    const fixed = answers("not json", `Here: ${JSON.stringify({ headers: ["A", "B"], rows: [["1", "2"]] })}`)
    expect((await runInlineAi({ text: table, action: "custom", prompt: "Add a column", context: "table" }, fixed.complete, never)).data).toEqual({ headers: ["A", "B"], rows: [["1", "2"]] })
    expect(fixed.prompts[1]).toContain("Your previous answer was invalid")
    await expect(runInlineAi({ text: table, action: "rewrite", context: "table" }, answers("no", "still no").complete, never)).rejects.toMatchObject({ status: 422 })
    await expect(runInlineAi({ text: "{bad", action: "rewrite", context: "table" }, answers().complete, never)).rejects.toMatchObject({ status: 400 })
  })

  it("cleans math and Mermaid answers", () => {
    expect(sanitizeMathResult("$$x^2$$")).toBe("x^2")
    expect(sanitizeMathResult("LaTeX: \\frac{1}{2}")).toBe("\\frac{1}{2}")
    expect(sanitizeMermaidResult("```mermaid\ngraph TD\n```\nThat's it.")).toBe("graph TD")
  })
})

describe("agent completions", () => {
  it("runs Claude Code and Codex with no tools and reads their final answer", () => {
    expect(completionArguments("claude")).toEqual(["-p", "--output-format", "json", "--tools", "", "--strict-mcp-config"])
    expect(completionArguments("codex")).toContain("sandbox_mode=\"read-only\"")
    expect(completionResult("claude", JSON.stringify({ type: "result", is_error: false, result: "Hi" }), "Claude Code")).toBe("Hi")
    expect(() => completionResult("claude", JSON.stringify({ type: "result", is_error: true, result: "Not logged in" }), "Claude Code")).toThrow("Not logged in")
    const codex = [
      { type: "thread.started", thread_id: "t" },
      { type: "item.completed", item: { id: "1", type: "agent_message", text: "First" } },
      { type: "item.completed", item: { id: "2", type: "agent_message", text: "Final" } },
      { type: "turn.completed" },
    ].map((line) => JSON.stringify(line)).join("\n")
    expect(completionResult("codex", codex, "Codex")).toBe("Final")
    expect(() => completionResult("codex", "", "Codex")).toThrow("Codex returned no answer.")
  })
})
