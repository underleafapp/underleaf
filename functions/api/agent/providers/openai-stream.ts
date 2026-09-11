import type { Logger } from "../../utils/logger"
import { AgentModelError } from "../model-errors"
import type { AgentToolCall, AgentModelUsage, StreamResponseResult } from "../model-types"

export interface AccumulatedToolCall {
  id: string
  name: string
  args: string
}

/** Shared assembler for Responses output items and Chat delta fragments. */
export class OpenAIToolCallAssembler {
  private readonly calls = new Map<number, AccumulatedToolCall>()

  private get(index: number, initial: AccumulatedToolCall = { id: "", name: "", args: "" }): AccumulatedToolCall {
    const existing = this.calls.get(index) ?? initial
    this.calls.set(index, existing)
    return existing
  }

  addResponsesItem(index: number, item: { id?: unknown; call_id?: unknown; name?: unknown; arguments?: unknown }): void {
    const current = this.get(index)
    const id = typeof item.call_id === "string" ? item.call_id : typeof item.id === "string" ? item.id : ""
    if (id) current.id = id
    if (typeof item.name === "string" && item.name) current.name = item.name
    if (typeof item.arguments === "string" && item.arguments) current.args = item.arguments
  }

  appendResponsesArguments(index: number, itemId: unknown, delta: unknown): void {
    const current = this.get(index, { id: typeof itemId === "string" ? itemId : "", name: "", args: "" })
    if (!current.id && typeof itemId === "string") current.id = itemId
    if (typeof delta === "string") current.args += delta
  }

  finishResponsesItem(index: number, item: { id?: unknown; call_id?: unknown; name?: unknown; arguments?: unknown }): void {
    this.addResponsesItem(index, item)
  }

  addChatDelta(index: number, delta: { id?: unknown; function?: { name?: unknown; arguments?: unknown } }): void {
    const current = this.get(index)
    if (typeof delta.id === "string" && delta.id) current.id = delta.id
    if (typeof delta.function?.name === "string" && delta.function.name) current.name = delta.function.name
    if (typeof delta.function?.arguments === "string") current.args += delta.function.arguments
  }

  get size(): number {
    return this.calls.size
  }

  parse(logger: Logger): AgentToolCall[] {
    const toolCalls: AgentToolCall[] = []
    for (const call of this.calls.values()) {
      if (!call.id || !call.name || !call.args.trim()) {
        throw new AgentModelError("MODEL_MALFORMED_TOOL_CALL", "The model returned an incomplete tool call.", { retryable: true })
      }
      try {
        const parsed: unknown = JSON.parse(call.args)
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Tool arguments must be an object")
        toolCalls.push({ id: call.id, name: call.name, args: parsed as Record<string, unknown> })
      } catch (error) {
        logger.warn("[model] failed to parse tool call args", { error, toolName: call.name })
        throw new AgentModelError("MODEL_MALFORMED_TOOL_CALL", "The model returned malformed tool arguments.", { retryable: true, cause: error })
      }
    }
    return toolCalls
  }
}

export function validateOpenAIResult(
  textContent: string,
  toolCalls: AgentToolCall[],
  finishReason: string,
  usage: AgentModelUsage,
  reasoningText: string,
): StreamResponseResult {
  const supportedFinishReasons = new Set(["stop", "tool_calls", "function_call", "length"])
  if (!supportedFinishReasons.has(finishReason)) throw new AgentModelError("MODEL_UNSUPPORTED_FINISH_REASON", "The model ended with an unsupported outcome.", { retryable: false })
  if (textContent.trim().length === 0 && toolCalls.length === 0) throw new AgentModelError("MODEL_EMPTY_RESPONSE", "The model returned no usable response.", { retryable: true })
  return { textContent, reasoningText, toolCalls, usage, finishReason }
}
