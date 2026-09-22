import type { Session, SessionMessage, SessionMessagePart } from "./types"

type RecordValue = Record<string, unknown>

export type AgentResumeInput =
  | { type: "answer"; questionId?: string; resumeToken: string; answer: string }
  | { type: "compile_result"; resumeToken: string; ok: boolean; diagnostics: string[] }
  | { type: "continue"; resumeToken: string }

function objectRecord(value: unknown): RecordValue | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : null
}

function callToolName(part: SessionMessagePart): unknown {
  return part.toolName || (part as { name?: unknown }).name
}

function callMatchesResume(part: SessionMessagePart, input: Exclude<AgentResumeInput, { type: "continue" }>): boolean {
  if (!part || typeof part !== "object" || part.type !== "tool-call") return false
  const expectedTool = input.type === "answer" ? "askUser" : "compileDocument"
  if (callToolName(part) !== expectedTool) return false
  if (input.type !== "answer" || !input.questionId) return true
  const args = objectRecord(part.input ?? part.args) ?? {}
  return typeof args.questionId !== "string" || args.questionId === input.questionId
}

function toolCallId(part: SessionMessagePart): string | null {
  const id = part.toolCallId || part.id
  return typeof id === "string" && id ? id : null
}

function resultPartIndex(message: SessionMessage, callId: string): number {
  if (message.role !== "tool" || !Array.isArray(message.content)) return -1
  return message.content.findIndex((part) => part?.type === "tool-result" && (part.toolCallId || part.id) === callId)
}

function resumedValue(part: SessionMessagePart, input: Exclude<AgentResumeInput, { type: "continue" }>): RecordValue {
  const output = objectRecord(part.output)
  const previous = objectRecord(output?.value) ?? {}
  const operation = objectRecord(previous.operation) ?? {}
  if (input.type === "answer") {
    return {
      ...previous,
      status: "answered",
      answer: input.answer,
      questionId: input.questionId ?? operation.questionId,
      operation,
    }
  }
  return {
    ...previous,
    status: "compiled",
    ok: input.ok,
    diagnostics: input.diagnostics,
    operation: { ...operation, ok: input.ok, diagnostics: input.diagnostics },
  }
}

/** Resume the most recent matching paused tool call while preserving provider-valid adjacency. */
export function applyAgentResume(session: Pick<Session, "messages">, input: AgentResumeInput): boolean {
  if (input.type === "continue") return true
  for (let assistantIndex = session.messages.length - 1; assistantIndex >= 0; assistantIndex--) {
    const assistant = session.messages[assistantIndex]
    if (assistant.role !== "assistant" || !Array.isArray(assistant.content)) continue
    const call = assistant.content.find((part) => callMatchesResume(part, input))
    if (!call) continue
    const callId = toolCallId(call)
    if (!callId) continue

    for (let toolIndex = assistantIndex + 1; toolIndex < session.messages.length; toolIndex++) {
      const toolMessage = session.messages[toolIndex]
      if (toolMessage.role !== "tool" || !Array.isArray(toolMessage.content)) break
      const partIndex = resultPartIndex(toolMessage, callId)
      if (partIndex < 0) continue
      const content = [...toolMessage.content]
      content[partIndex] = {
        ...content[partIndex],
        output: { type: "json", value: resumedValue(content[partIndex], input) },
      }
      session.messages[toolIndex] = { ...toolMessage, content }
      return true
    }
  }
  return false
}
