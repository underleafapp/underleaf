import type { ChatCompletionChunk } from "openai/resources/chat/completions/completions"
import type { Logger } from "../../utils/logger"
import { DEEPSEEK_BASE_URL, type Provider } from "../types"
import { isAbortLike, createAgentAbortError, throwIfAborted } from "../model-errors"
import { createCallSignal, createTimeoutError, STREAM_SILENCE_TIMEOUT_MS } from "../timeouts"
import { getModelCapabilities } from "../capability-registry"
import type { StreamResponseParams, StreamResponseResult } from "../model-types"
import { convertToOpenAIMessages, convertToResponsesInput, convertToOpenAITools, convertToResponsesTools, validateProviderMedia } from "./messages"
import { mapReasoningEffort } from "../reasoning"
import { OpenAIToolCallAssembler, validateOpenAIResult } from "./openai-stream"

interface ResponsesEvent {
  type: string
  delta?: unknown
  output_index?: unknown
  item_id?: unknown
  name?: unknown
  arguments?: unknown
  message?: unknown
  item?: { type?: unknown; id?: unknown; call_id?: unknown; name?: unknown; arguments?: unknown }
  response?: {
    usage?: { input_tokens?: unknown; output_tokens?: unknown; total_tokens?: unknown }
    status?: unknown
    incomplete_details?: { reason?: unknown }
    error?: { message?: unknown }
  }
}

interface OpenAIClient {
  responses?: { create: (params: unknown, options?: { signal?: AbortSignal }) => Promise<AsyncIterable<ResponsesEvent>> }
  chat: { completions: { create: (params: unknown, options?: { signal?: AbortSignal }) => Promise<AsyncIterable<ChatCompletionChunk>> } }
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

function responsesFinishReason(response: NonNullable<ResponsesEvent["response"]>, hasToolCalls: boolean): string {
  if (response.status === "incomplete" && response.incomplete_details?.reason === "max_output_tokens") return "length"
  return hasToolCalls ? "tool_calls" : "stop"
}

async function streamOpenAIResponses(openai: OpenAIClient, params: StreamResponseParams): Promise<StreamResponseResult> {
  const { modelName, systemPrompt, messages, tools, signal, logger, onChunk, reasoningEffort } = params
  const responsesInput = convertToResponsesInput(messages)
  const responsesTools = tools.length > 0 ? convertToResponsesTools(tools) : undefined
  const { openaiEffort } = mapReasoningEffort(reasoningEffort)
  const capabilities = getModelCapabilities("openai", modelName)
  const createParams: Record<string, unknown> = {
    model: modelName,
    instructions: systemPrompt,
    input: responsesInput,
    tools: responsesTools,
    stream: true,
  }
  if (capabilities.reasoning && openaiEffort) createParams.reasoning = { effort: openaiEffort }
  if (!capabilities.reasoning) createParams.temperature = 0.2
  if (responsesTools?.length && params.forceToolChoice) createParams.tool_choice = "required"

  const call = createCallSignal(signal, STREAM_SILENCE_TIMEOUT_MS)
  const assembler = new OpenAIToolCallAssembler()
  let finishReason = "stop"
  let receivedTerminalEvent = false
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  const textParts: string[] = []
  const reasoningTextParts: string[] = []

  try {
    throwIfAborted(signal)
    const stream = await openai.responses?.create(createParams, { signal: call.signal })
    if (!stream) throw new Error("OpenAI Responses transport is unavailable")
    for await (const event of stream) {
      throwIfAborted(signal)
      call.reset()
      const delta = stringValue(event.delta)
      if (event.type === "response.output_text.delta" && delta) {
        textParts.push(delta)
        await onChunk({ type: "text", content: delta })
      } else if (event.type === "response.reasoning_text.delta" && delta) {
        reasoningTextParts.push(delta)
        await onChunk({ type: "reasoning", content: delta })
      } else if (event.type === "response.output_item.added" && event.item?.type === "function_call") {
        assembler.addResponsesItem(numberValue(event.output_index) ?? assembler.size, event.item)
      } else if (event.type === "response.function_call_arguments.delta") {
        assembler.appendResponsesArguments(numberValue(event.output_index) ?? 0, event.item_id, event.delta)
      } else if (event.type === "response.function_call_arguments.done") {
        assembler.finishResponsesItem(numberValue(event.output_index) ?? 0, {
          id: event.item_id,
          name: event.name,
          arguments: event.arguments,
        })
      } else if (event.type === "response.output_item.done" && event.item?.type === "function_call") {
        assembler.finishResponsesItem(numberValue(event.output_index) ?? 0, event.item)
      } else if (event.type === "response.completed") {
        receivedTerminalEvent = true
        const response = event.response
        if (response?.usage) {
          usage = {
            promptTokens: numberValue(response.usage.input_tokens) ?? 0,
            completionTokens: numberValue(response.usage.output_tokens) ?? 0,
            totalTokens: numberValue(response.usage.total_tokens) ?? 0,
          }
        }
        if (response?.status === "failed") {
          throw new Error(stringValue(response.error?.message) || "Model response failed")
        }
        if (response?.status === "completed" || response?.status === "incomplete") {
          finishReason = responsesFinishReason(response, assembler.size > 0)
        }
        if (response?.error) throw new Error(stringValue(response.error.message) || "Model response failed")
      } else if (event.type === "response.failed") {
        throw new Error(stringValue(event.response?.error?.message) || stringValue(event.message) || "Model response failed")
      } else if (event.type === "error") {
        throw new Error(stringValue(event.message) || "Stream error received from model")
      }
    }
  } catch (error: unknown) {
    if (isAbortLike(error) || (error instanceof Error && (error.name === "TimeoutError" || error.name === "APIConnectionTimeoutError"))) {
      if (signal?.aborted) {
        logger.warn("OpenAI Responses stream aborted")
        throw createAgentAbortError()
      }
      logger.warn("OpenAI Responses stream silence timeout, treating as transient", { modelName })
      throw createTimeoutError()
    }
    throw error
  } finally {
    call.cleanup()
  }

  if (!receivedTerminalEvent) throw new Error("OpenAI Responses stream ended before a terminal response event")
  if (assembler.size > 0 && finishReason === "stop") finishReason = "tool_calls"
  return validateOpenAIResult(textParts.join(""), assembler.parse(logger), finishReason, usage, reasoningTextParts.join(""))
}

async function streamOpenAICompletions(openai: OpenAIClient, params: StreamResponseParams): Promise<StreamResponseResult> {
  const { provider, modelName, systemPrompt, messages, tools, signal, logger, onChunk, reasoningEffort } = params
  const isDeepSeek = provider === "deepseek"
  const openaiMessages = convertToOpenAIMessages(systemPrompt, messages, isDeepSeek)
  const openaiTools = tools.length > 0 ? convertToOpenAITools(tools) : undefined
  const { openaiEffort, deepseek } = mapReasoningEffort(reasoningEffort)
  const capabilities = getModelCapabilities(provider, modelName)
  const createParams: Record<string, unknown> = {
    model: modelName,
    messages: openaiMessages,
    tools: openaiTools,
    stream: true,
    stream_options: { include_usage: true },
  }
  if (capabilities.reasoning && !isDeepSeek && openaiEffort) {
    createParams.reasoning_effort = modelName === "gpt-5.6-luna" && openaiTools?.length ? "none" : openaiEffort
  }
  if (isDeepSeek && deepseek) {
    createParams.extra_body = { thinking: { type: deepseek.thinking } }
    if (deepseek.thinking === "enabled" && deepseek.effort) createParams.reasoning_effort = deepseek.effort
  }
  if (!capabilities.reasoning) {
    createParams.temperature = 0.2
    createParams.seed = 42
  }
  if (openaiTools?.length && params.forceToolChoice && !isDeepSeek) createParams.tool_choice = "required"

  const call = createCallSignal(signal, STREAM_SILENCE_TIMEOUT_MS)
  const assembler = new OpenAIToolCallAssembler()
  let finishReason = "stop"
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  const textParts: string[] = []
  const reasoningTextParts: string[] = []
  try {
    throwIfAborted(signal)
    const stream = await openai.chat.completions.create(createParams, { signal: call.signal })
    for await (const chunk of stream) {
      throwIfAborted(signal)
      call.reset()
      const choice = chunk.choices?.[0]
      if (!choice) {
        if (chunk.usage) usage = { promptTokens: chunk.usage.prompt_tokens ?? 0, completionTokens: chunk.usage.completion_tokens ?? 0, totalTokens: chunk.usage.total_tokens ?? 0 }
        continue
      }
      if (choice.finish_reason) finishReason = choice.finish_reason
      const delta = choice.delta
      if (!delta) continue
      if (delta.content) {
        textParts.push(delta.content)
        await onChunk({ type: "text", content: delta.content })
      }
      const reasoningContent = (delta as unknown as Record<string, unknown>).reasoning_content
      if (typeof reasoningContent === "string" && reasoningContent) {
        reasoningTextParts.push(reasoningContent)
        await onChunk({ type: "reasoning", content: reasoningContent })
      }
      if (delta.tool_calls) {
        for (const toolCall of delta.tool_calls) assembler.addChatDelta(toolCall.index ?? 0, toolCall)
      }
    }
  } catch (error: unknown) {
    if (isAbortLike(error) || (error instanceof Error && (error.name === "TimeoutError" || error.name === "APIConnectionTimeoutError"))) {
      if (signal?.aborted) {
        logger.warn("OpenAI stream aborted")
        throw createAgentAbortError()
      }
      logger.warn("OpenAI stream silence timeout, treating as transient", { provider, modelName })
      throw createTimeoutError()
    }
    throw error
  } finally {
    call.cleanup()
  }
  return validateOpenAIResult(textParts.join(""), assembler.parse(logger), finishReason, usage, reasoningTextParts.join(""))
}

export async function streamOpenAI(params: StreamResponseParams): Promise<StreamResponseResult> {
  const { provider, apiKey } = params
  // Ref/file references must have been hydrated and signature-validated before
  // they cross the provider boundary. Otherwise an unresolved URL could be
  // sent to a model or produce a misleading empty answer.
  validateProviderMedia(provider, params.messages)
  const isDeepSeek = provider === "deepseek"
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey, ...(isDeepSeek ? { baseURL: DEEPSEEK_BASE_URL } : {}) }) as unknown as OpenAIClient
  if (!isDeepSeek && typeof openai.responses?.create === "function") return streamOpenAIResponses(openai, params)
  return streamOpenAICompletions(openai, params)
}
