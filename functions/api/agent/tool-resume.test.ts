import { describe, expect, it } from "vitest"
import { applyAgentResume } from "./tool-resume"
import type { Session } from "./types"

function messages(toolName: string, input: Record<string, unknown> = {}): Session["messages"] {
  return [
    {
      role: "assistant",
      content: [{ type: "tool-call", toolCallId: "call-1", toolName, input }],
    },
    {
      role: "tool",
      content: [{
        type: "tool-result",
        toolCallId: "call-1",
        toolName,
        output: { type: "json", value: { status: "waiting", operation: { type: toolName } } },
      }],
    },
  ]
}

describe("agent tool resume", () => {
  it("writes an answer into the matching tool result without adding messages", () => {
    const session = { messages: messages("askUser", { questionId: "q-1" }) }
    expect(applyAgentResume(session, {
      type: "answer",
      resumeToken: "token",
      questionId: "q-1",
      answer: "APA",
    })).toBe(true)
    expect(session.messages).toHaveLength(2)
    expect(session.messages[1].content[0]).toMatchObject({
      output: { value: { status: "answered", answer: "APA", questionId: "q-1" } },
    })
  })

  it("updates compile diagnostics in both the result and operation", () => {
    const session = { messages: messages("compileDocument") }
    expect(applyAgentResume(session, {
      type: "compile_result",
      resumeToken: "token",
      ok: false,
      diagnostics: ["line 2"],
    })).toBe(true)
    expect(session.messages[1].content[0]).toMatchObject({
      output: {
        value: {
          status: "compiled",
          ok: false,
          diagnostics: ["line 2"],
          operation: { ok: false, diagnostics: ["line 2"] },
        },
      },
    })
  })

  it("rejects a mismatched explicit question identity", () => {
    const session = { messages: messages("askUser", { questionId: "q-1" }) }
    expect(applyAgentResume(session, {
      type: "answer",
      resumeToken: "token",
      questionId: "q-2",
      answer: "No",
    })).toBe(false)
  })

  it("supports legacy questions without questionId", () => {
    const session = { messages: messages("askUser") }
    expect(applyAgentResume(session, {
      type: "answer",
      resumeToken: "token",
      questionId: "q-new",
      answer: "Yes",
    })).toBe(true)
  })

  it("treats continue as an in-place resume that needs no tool result", () => {
    expect(applyAgentResume({ messages: [] }, { type: "continue", resumeToken: "token" })).toBe(true)
  })
})
