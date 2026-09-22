import type { Env } from "./types"
import type { Logger } from "../utils/logger"
import type { AgentMessage, AgentToolCall, StreamResponseParams } from "./model-types"
import type { ModelCandidate } from "./candidate-policy"
import { shouldRetryModelCandidate, streamGemini, streamOpenAI } from "./model"
import { TOOL_DEFINITIONS } from "./tools"
import { hasPendingSteers } from "./steering"
import { isAgentTurnCancellationRequested } from "./turns"
import type { WorkerModelResponse } from "./worker-messages"
import { isLikelyMutationRequest } from "./integrity"

type AbortReason = "steer" | "cancel" | null

interface StreamAgentModelParams {
  env: Env
  userId: string
  sessionId: string
  turnId: string
  candidates: readonly ModelCandidate[]
  systemPrompt: string
  messages: readonly AgentMessage[]
  userRequest: string
  reasoningEffort?: string
  logger: Logger
}

export interface StreamAgentModelResult {
  response: WorkerModelResponse | null
  abortedReason: AbortReason
}

function parseToolArgs(value?: string): Record<string, unknown> {
  if (!value) return {}
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

function createChunkBuffer(): {
  onChunk: StreamResponseParams["onChunk"]
  response: (providerResponse: WorkerModelResponse) => WorkerModelResponse
} {
  let text = ""
  let reasoning = ""
  const toolCalls: AgentToolCall[] = []
  return {
    onChunk: async (chunk) => {
      if (chunk.type === "text" && chunk.content) text += chunk.content
      else if (chunk.type === "reasoning" && chunk.content) reasoning += chunk.content
      else if (chunk.type === "tool_call") {
        toolCalls.push({
          id: chunk.toolCallId || `call_${toolCalls.length}`,
          name: chunk.toolName || "",
          args: parseToolArgs(chunk.args),
        })
      }
    },
    response: (providerResponse) => ({
      textContent: providerResponse.textContent || text,
      reasoningText: providerResponse.reasoningText || reasoning,
      toolCalls: providerResponse.toolCalls.length > 0 ? providerResponse.toolCalls : toolCalls,
      usage: providerResponse.usage,
    }),
  }
}

function createControlWatcher(
  params: Pick<StreamAgentModelParams, "env" | "userId" | "sessionId" | "turnId">,
  controller: AbortController,
  onAbort: (reason: Exclude<AbortReason, null>) => void,
): ReturnType<typeof setInterval> {
  return setInterval(async () => {
    if (controller.signal.aborted) return
    try {
      if (await isAgentTurnCancellationRequested(params.env.DB, params.userId, params.turnId)) {
        onAbort("cancel")
        controller.abort()
      } else if (await hasPendingSteers(params.env.DB, params.userId, params.sessionId, params.turnId)) {
        onAbort("steer")
        controller.abort()
      }
    } catch {
      // A transient watcher read must not abort a healthy provider request.
    }
  }, 350)
}

async function streamCandidate(
  candidate: ModelCandidate,
  apiKey: string,
  params: StreamAgentModelParams,
  signal: AbortSignal,
): Promise<WorkerModelResponse> {
  const buffer = createChunkBuffer()
  const common = {
    modelName: candidate.modelName,
    systemPrompt: params.systemPrompt,
    messages: params.messages,
    tools: TOOL_DEFINITIONS,
    apiKey,
    signal,
    logger: params.logger,
    onChunk: buffer.onChunk,
    reasoningEffort: params.reasoningEffort,
  }
  const response = candidate.provider === "gemini"
    ? await streamGemini({ ...common, provider: "gemini" })
    : await streamOpenAI({
        ...common,
        provider: candidate.provider,
        forceToolChoice: isLikelyMutationRequest(params.userRequest),
      })
  return buffer.response({
    textContent: response.textContent,
    reasoningText: response.reasoningText,
    toolCalls: response.toolCalls,
    usage: { totalTokens: response.usage.totalTokens },
  })
}

export async function streamAgentModelResponse(params: StreamAgentModelParams): Promise<StreamAgentModelResult> {
  const controller = new AbortController()
  let abortedReason: AbortReason = null
  let lastError: unknown = null
  const watcher = createControlWatcher(params, controller, (reason) => { abortedReason = reason })
  try {
    for (const candidate of params.candidates) {
      for (let keyIndex = 0; keyIndex < candidate.apiKeys.length; keyIndex++) {
        try {
          const response = await streamCandidate(candidate, candidate.apiKeys[keyIndex] ?? "", params, controller.signal)
          return { response, abortedReason }
        } catch (error) {
          if (abortedReason) return { response: null, abortedReason }
          lastError = error
          if (!shouldRetryModelCandidate(error)) throw error
          params.logger.warn("[agent worker] candidate failed, discarding buffer and trying fallback", {
            provider: candidate.provider,
            model: candidate.modelName,
            keyIndex,
            error: String(error),
          })
        }
      }
    }
  } finally {
    clearInterval(watcher)
  }
  if (lastError) throw lastError
  return { response: null, abortedReason }
}
