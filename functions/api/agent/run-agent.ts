import type { Session, Env, Provider, StreamChunk } from "./types"
import type { BudgetReservation } from "../utils/budget"
import type { Logger } from "../utils/logger"
import { sanitizeMessages, classifyTask, repairToolCallOrdering, extractTextFromContent } from "./messages"
import { streamOpenAI, streamGemini, selectProvider, getApiKeys, getDefaultModel } from "./model"
import { TOOL_DEFINITIONS, executeTool, type ToolResult } from "./tools"
import { computeAgentDocumentDigest } from "./document"
import { hydrateImageReferences } from "./media"
import { saveSession, pruneSessions, releaseContinuationClaim } from "./session"
import { releaseBudget } from "../utils/budget"
import { SYSTEM_PROMPT } from "./prompts"
import { CONTINUATION_TOKEN_TTL_MS, MAX_AUTO_CONTINUATIONS, MAX_MESSAGES } from "./constants"

interface RunAgentParams {
  env: Env
  session: Session
  userId: string
  send: (data: unknown) => Promise<void>
  writer: WritableStreamDefaultWriter
  userPlan: string
  logger: Logger
  modelPreference: string
  reasoningEffort?: string
  budgetReservation?: BudgetReservation
  skipTotalSettlement?: boolean
  clientSignal?: AbortSignal
  overallTimeoutMs?: number
}

const MAX_STEPS = 16

function operationSummary(result: ToolResult): string {
  if (!result.success) return `${result.toolName} failed: ${result.error ?? "invalid operation"}`
  switch (result.toolName) {
    case "insertNodes": return "Inserted Plate nodes"
    case "replaceNode": return "Replaced a Plate node"
    case "removeNodes": return "Removed Plate nodes"
    case "moveNodes": return "Moved Plate nodes"
    case "setTitle": return "Updated document title"
    case "setPublishing": return "Updated publishing settings"
    case "setVariables": return "Updated document variables"
    case "selectTemplate": return "Applied a native document template"
    case "compileDocument": return "Requested document compilation"
    default: return result.toolName
  }
}

export async function runAgentLoop(params: RunAgentParams): Promise<void> {
  const { env, session, userId, send, writer, userPlan, logger, modelPreference, reasoningEffort, budgetReservation, skipTotalSettlement, clientSignal } = params
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), params.overallTimeoutMs ?? 180_000)
  const abort = () => controller.abort()
  if (clientSignal?.aborted) controller.abort()
  else clientSignal?.addEventListener("abort", abort, { once: true })

  const initialContent = JSON.stringify(session.content)
  const initialTitle = session.title
  const initialPublishing = JSON.stringify(session.publishing)
  const initialVariables = JSON.stringify(session.variables ?? [])
  // index.ts canonicalizes this at the request boundary; compute again here
  // rather than trusting a persisted hint so every emitted base digest matches
  // the exact state supplied to the model.
  const initialDigest = computeAgentDocumentDigest({ content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [] })
  let tokens = 0
  let step = 0
  let stopReason: "timeout" | "step_limit" | "model_stopped" | undefined
  let question: Record<string, unknown> | null = null
  let compileRequested = false
  let completed: Record<string, unknown> | null = null
  let budgetSettled = false

  try {
    const lastUser = [...session.messages].reverse().find((message) => message.role === "user")
    const userText = lastUser ? extractTextFromContent(lastUser.content) : ""
    const selected = selectProvider(modelPreference, {
      hasOpenAI: Boolean(env.OPENAI_API_KEY || env.OPENAI_API_KEYS),
      hasGemini: Boolean(env.GEMINI_API_KEY || env.GEMINI_API_KEYS),
      hasDeepSeek: false,
      userPlan,
    })
    const provider: Provider = selected.provider
    const modelName = selected.modelName || getDefaultModel(provider, false, env)
    const keys = getApiKeys(env, provider)
    if (!keys.length) throw new Error(`No API keys available for ${provider}`)
    await send({ type: "model_info", model: modelName, provider, complexity: classifyTask(userText, session.content.length, session.messages), max_steps: MAX_STEPS })

    let currentMessages = [...session.messages]
    const imageCache = new Map<string, string>()
    while (step < MAX_STEPS && session.status === "active") {
      if (controller.signal.aborted) {
        if (clientSignal?.aborted) throw new Error("AGENT_ABORTED")
        stopReason = "timeout"
        break
      }
      step++
      const lessonsText = Array.isArray(session.lessons) && session.lessons.length > 0 ? `\n\nUSER PREFERENCES & PAST LESSONS:\n${session.lessons.join("\n")}` : ""
      const systemPrompt = `${SYSTEM_PROMPT}${lessonsText}\n\nCURRENT DOCUMENT STATE (Plate JSON):\n${JSON.stringify(session.content)}\n\nTITLE: ${session.title}\nPUBLISHING: ${JSON.stringify(session.publishing)}\nVARIABLES: ${JSON.stringify(session.variables ?? [])}\n\nUse only the native Plate operations in the tool catalog. Read before editing. Preserve untouched node fields exactly. There is no plan/build mode.`
      const providerMessages = await hydrateImageReferences(env.DB, env.DATA_BUCKET, userId, currentMessages, imageCache)
      const prepared = sanitizeMessages(providerMessages)
      const onChunk = async (chunk: StreamChunk) => {
        if (chunk.type === "text" || chunk.type === "reasoning") await send({ type: chunk.type, content: chunk.content })
      }
      let response: Awaited<ReturnType<typeof streamGemini>> | null = null
      let lastProviderError: unknown = null
      for (let keyIndex = 0; keyIndex < keys.length; keyIndex++) {
        const apiKey = keys[keyIndex]
        try {
          response = provider === "gemini"
            ? await streamGemini({ provider, modelName, systemPrompt, messages: prepared, tools: TOOL_DEFINITIONS, apiKey, signal: controller.signal, logger, onChunk, reasoningEffort })
            : await streamOpenAI({ provider, modelName, systemPrompt, messages: prepared, tools: TOOL_DEFINITIONS, apiKey, signal: controller.signal, logger, onChunk, reasoningEffort, forceToolChoice: false })
          break
        } catch (err) {
          lastProviderError = err
          const errMsg = err instanceof Error ? err.message : String(err)
          const isRateLimitOrTimeout = errMsg.includes("429") || errMsg.includes("quota") || errMsg.includes("rate limit") || errMsg.includes("RATE_LIMIT")
          if (isRateLimitOrTimeout && keyIndex < keys.length - 1) {
            logger.warn(`[agent] API key ${keyIndex} rate limited, trying next key`)
            continue
          }
          throw err
        }
      }
      if (!response) throw lastProviderError || new Error("No provider response")
      tokens += response.usage.totalTokens

      const assistantParts = [
        ...(response.reasoningText ? [{ type: "reasoning", text: response.reasoningText }] : []),
        ...(response.textContent ? [{ type: "text", text: response.textContent }] : []),
        ...response.toolCalls.map((call) => ({ type: "tool-call", toolCallId: call.id, toolName: call.name, input: call.args })),
      ]
      if (assistantParts.length) {
        const assistant = { role: "assistant" as const, content: assistantParts }
        session.messages.push(assistant)
        currentMessages.push(assistant)
      }

      if (!response.toolCalls.length) {
        stopReason = "model_stopped"
        break
      }

      const toolResults = response.toolCalls.map((call) => {
        const toolResult = executeTool(call.name, call.args, session, initialContent)
        if (toolResult.operation) void send({ type: "operation", operation: toolResult.operation, baseDigest: initialDigest, documentRevision: session.documentRevision, documentCloudVersion: session.documentCloudVersion })
        if (toolResult.success && toolResult.toolName === "askUser") question = toolResult.operation ?? null
        if (toolResult.success && toolResult.toolName === "compileDocument") compileRequested = true
        if (toolResult.success && toolResult.toolName === "complete") completed = toolResult.operation ?? null
        return { call, toolResult }
      })
      const toolMessage = { role: "tool" as const, content: toolResults.map(({ call, toolResult }) => ({ type: "tool-result", toolCallId: call.id, toolName: call.name, output: { type: "json", value: toolResult.success ? { ok: true, operation: toolResult.operation, state: toolResult.state } : { ok: false, error: toolResult.error } } })) }
      session.messages.push(toolMessage)
      currentMessages.push(toolMessage)
      await send({
        type: "operations_applied",
        operations: toolResults.filter(({ toolResult }) => toolResult.operation).map(({ toolResult }) => toolResult.operation),
        content: session.content,
        title: session.title,
        publishing: session.publishing,
        variables: session.variables ?? [],
        baseDigest: initialDigest,
        documentDigest: computeAgentDocumentDigest({ content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [] }),
        documentRevision: session.documentRevision,
        documentCloudVersion: session.documentCloudVersion,
      })
      if (question || compileRequested || completed) break
      if (toolResults.some(({ toolResult }) => !toolResult.success)) await send({ type: "tool_error", message: toolResults.filter(({ toolResult }) => !toolResult.success).map(({ toolResult }) => operationSummary(toolResult)).join("\n") })
    }

    if (!stopReason && step >= MAX_STEPS && session.status === "active") stopReason = "step_limit"
    if (budgetReservation) {
      const { settleBudget } = await import("../utils/budget")
      await settleBudget(env, userPlan, userId, 50_000, tokens, { skipTotal: skipTotalSettlement })
      budgetSettled = true
    }

    const finalDigest = computeAgentDocumentDigest({ content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [] })
    const changed = finalDigest !== initialDigest || JSON.stringify(session.content) !== initialContent || session.title !== initialTitle || JSON.stringify(session.publishing) !== initialPublishing || JSON.stringify(session.variables ?? []) !== initialVariables
    let continuation: { token: string; reason: "timeout" | "step_limit" } | null = null
    if (session.status === "active" && stopReason) {
      if (changed && (stopReason === "timeout" || stopReason === "step_limit") && (session.agentContinuationCount ?? 0) < MAX_AUTO_CONTINUATIONS) {
        const token = crypto.randomUUID()
        session.agentContinuationToken = token
        session.agentContinuationReason = stopReason
        session.agentContinuationExpiresAt = Date.now() + CONTINUATION_TOKEN_TTL_MS
        continuation = { token, reason: stopReason }
      }
    }
    if (question || continuation) {
      session.status = "waiting"
    } else if (completed) {
      session.status = "complete"
    } else {
      session.status = "active"
    }
    // The persisted digest represents the latest state that a continuation is
    // allowed to resume from. The original turn base is sent separately in
    // SSE events for the browser's stale-edit guard.
    session.documentDigest = finalDigest
    session.updatedAt = Date.now()
    session.messages = repairToolCallOrdering(session.messages.slice(-MAX_MESSAGES))
    const saved = await saveSession(env.DB, userId, session, logger)
    if (!saved) await send({ type: "persistence_error", message: "The latest agent state could not be saved." })
    if (completed) await send({ type: "complete", message: completed.message ?? "Done.", content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [], baseDigest: initialDigest, documentDigest: finalDigest, documentRevision: session.documentRevision, documentCloudVersion: session.documentCloudVersion })
    else if (question) await send({ type: "question", ...question })
    else if (compileRequested) await send({ type: "compile_request", content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [], baseDigest: initialDigest, documentDigest: finalDigest, documentRevision: session.documentRevision, documentCloudVersion: session.documentCloudVersion })
    else if (continuation) await send({ type: "continuation_available", ...continuation, content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [], baseDigest: initialDigest, documentDigest: finalDigest, documentRevision: session.documentRevision, documentCloudVersion: session.documentCloudVersion })
    else await send({ type: "complete", message: "Done.", content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [], baseDigest: initialDigest, documentDigest: finalDigest, documentRevision: session.documentRevision, documentCloudVersion: session.documentCloudVersion })
    await pruneSessions(env.DB, userId, userPlan)
  } catch (error) {
    // The reservation is made before the SSE stream starts. Client disconnect
    // and provider aborts skip the normal settlement block, so explicitly
    // release the reservation and clear any continuation lease before
    // propagating the error to the stream wrapper.
    if (budgetReservation && !budgetSettled) {
      await releaseBudget(env, budgetReservation, userPlan, userId).catch((releaseError) => {
        logger.warn("[agent] failed to release budget after aborted run", { error: releaseError, sessionId: session.id })
      })
    }
    if (session.agentContinuationClaimId) {
      await releaseContinuationClaim(env.DB, userId, session.id, session.agentContinuationClaimId).catch((releaseError) => {
        logger.warn("[agent] failed to release continuation claim after aborted run", { error: releaseError, sessionId: session.id })
      })
    }
    throw error
  } finally {
    clearTimeout(timeout)
    clientSignal?.removeEventListener("abort", abort)
    if (!writer.locked) await writer.close().catch(() => {})
  }
}
