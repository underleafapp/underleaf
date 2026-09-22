import type { StreamResponseParams, StreamResponseResult } from "../model-types"
import { AgentModelError, createAgentAbortError, throwIfAborted } from "../model-errors"
import { createCallSignal, createTimeoutError, STREAM_SILENCE_TIMEOUT_MS, withParentAbort } from "../timeouts"
import { getModelCapabilities } from "../capability-registry"
import { convertToGeminiMessages, convertToGeminiTools, validateProviderMedia } from "./messages"
import { mapReasoningEffort } from "../reasoning"

interface GeminiFunctionCall {
  id?: unknown
  name?: unknown
  args?: unknown
}

interface GeminiChunk {
  text?: unknown
  functionCalls?: GeminiFunctionCall[]
  candidates?: Array<{ finishReason?: unknown; content?: { parts?: Array<{ thought?: unknown; text?: unknown }> } }>
  usageMetadata?: { promptTokenCount?: unknown; candidatesTokenCount?: unknown; totalTokenCount?: unknown }
}

interface GeminiResponse extends AsyncIterable<GeminiChunk> {}

interface GeminiClient {
  models: {
    generateContentStream: (params: unknown) => Promise<GeminiResponse>
  }
}

function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

export async function streamGemini(params: StreamResponseParams): Promise<StreamResponseResult> {
  const { modelName, systemPrompt, messages, tools, apiKey, signal, logger, onChunk, reasoningEffort } = params
  validateProviderMedia("gemini", messages)
  const { GoogleGenAI } = await import("@google/genai")
  const ai = new GoogleGenAI({ apiKey }) as unknown as GeminiClient
  throwIfAborted(signal)
  const { contents, systemInstruction } = convertToGeminiMessages(systemPrompt, messages)
  const geminiTools = tools.length > 0 ? convertToGeminiTools(tools) : undefined
  const capabilities = getModelCapabilities("gemini", modelName)
  const { geminiThinking } = mapReasoningEffort(reasoningEffort)
  const callSignal = createCallSignal(signal, STREAM_SILENCE_TIMEOUT_MS)
  let result: StreamResponseResult | undefined
  try {
    const response = await withParentAbort(ai.models.generateContentStream({
      model: modelName,
      contents,
      config: {
        systemInstruction,
        tools: geminiTools,
        temperature: 0.4,
        abortSignal: callSignal.signal,
        ...(capabilities.reasoning && geminiThinking ? { thinkingConfig: { includeThoughts: true } } : {}),
      },
    }), callSignal.signal)
    const iterator = response[Symbol.asyncIterator]()
    let finishReason = "stop"
    let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
      const toolCalls: StreamResponseResult["toolCalls"] = []
      const seenToolCalls = new Set<string>()
      const seenAnonymousToolCalls = new Set<string>()
    const textParts: string[] = []
    const reasoningTextParts: string[] = []
    while (true) {
      const next = await withParentAbort(iterator.next(), callSignal.signal)
      throwIfAborted(callSignal.signal)
      if (next.done) break
      callSignal.reset()
      const chunk = next.value
      const text = stringValue(chunk.text)
      if (text) {
        textParts.push(text)
        await onChunk({ type: "text", content: text })
      }
      for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
        const thought = part.thought === true
        const thoughtText = stringValue(part.text)
        if (thought && thoughtText) {
          reasoningTextParts.push(thoughtText)
          await onChunk({ type: "reasoning", content: thoughtText })
        }
      }
      const candidateFinishReason = stringValue(chunk.candidates?.[0]?.finishReason)
      if (candidateFinishReason) finishReason = candidateFinishReason.toLowerCase()
      for (const functionCall of chunk.functionCalls ?? []) {
        const name = stringValue(functionCall.name) || ""
        const args = functionCall.args ?? {}
        if (!name || typeof args !== "object" || args === null || Array.isArray(args)) {
          throw new AgentModelError("MODEL_MALFORMED_TOOL_CALL", "The model returned malformed tool arguments.", { retryable: true })
        }
        const id = stringValue(functionCall.id)
        if (id && seenToolCalls.has(id)) continue
        // Gemini can repeat the same function call in more than one stream
        // chunk without supplying an id. Reusing a random id for each chunk
        // would execute the tool repeatedly; collapse identical anonymous
        // calls while retaining the first call's arguments.
        if (!id) {
          let fingerprint: string
          try {
            fingerprint = `${name}:${JSON.stringify(args)}`
          } catch {
            fingerprint = `${name}:${String(args)}`
          }
          if (seenAnonymousToolCalls.has(fingerprint)) continue
          seenAnonymousToolCalls.add(fingerprint)
        }
        if (id) seenToolCalls.add(id)
        toolCalls.push({ id: id || `fc_${crypto.randomUUID()}`, name, args: args as Record<string, unknown> })
      }
      if (chunk.usageMetadata) usage = { promptTokens: numberValue(chunk.usageMetadata.promptTokenCount), completionTokens: numberValue(chunk.usageMetadata.candidatesTokenCount), totalTokens: numberValue(chunk.usageMetadata.totalTokenCount) }
    }
    result = { textContent: textParts.join(""), reasoningText: reasoningTextParts.join(""), toolCalls, usage, finishReason }
  } catch (error: unknown) {
    if (signal?.aborted) throw createAgentAbortError()
    if (callSignal.signal.aborted) throw createTimeoutError()
    throw error
  } finally {
    callSignal.cleanup()
  }

  if (!result) throw new Error("Gemini stream ended without a result")
  const normalizedFinishReason = result.finishReason.toLowerCase()
  if (!new Set(["stop", "tool_calls", "function_call", "length", ""]).has(normalizedFinishReason)) {
    throw new AgentModelError("MODEL_UNSUPPORTED_FINISH_REASON", "The model ended with an unsupported outcome.", { retryable: false })
  }
  if (result.textContent.trim().length === 0 && result.toolCalls.length === 0) throw new AgentModelError("MODEL_EMPTY_RESPONSE", "The model returned no usable response.", { retryable: true })
  return result
}
