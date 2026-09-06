import type { Session, Env, StreamChunk } from "./types"
import type { BudgetReservation } from "../utils/budget"
import type { Logger } from "../utils/logger"
import { sanitizeMessages, boundProviderMessages, buildDocumentManifest, classifyTask, repairToolCallOrdering, extractTextFromContent } from "./messages"
import { streamOpenAI, streamGemini, resolveAgentModel, resolveAgentModelCandidates, validateProviderMedia, createAgentAbortError, normalizeAgentModelError, AgentModelError } from "./model"
import { TOOL_DEFINITIONS, applyAgentResume, executeTool, type AgentResumeInput, type ToolResult } from "./tools"
import { computeAgentDocumentDigest } from "./document"
import { hydrateImageReferences } from "./media"
import { saveSession, pruneSessions, releaseContinuationClaim } from "./session"
import { finishAgentTurn, isAgentTurnCancellationRequested, mirrorAgentTurnOnSession, renewAgentTurnLease, setAgentTurnWaiting } from "./turns"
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
  /** Durable turn identity/hooks are optional during the v1->v2 rollout. */
  turnId?: string
  leaseId?: string
  onTurnStatus?: (status: "running" | "waiting_user" | "waiting_compile" | "waiting_continue" | "completed" | "failed" | "cancelled", details?: { code?: string; message?: string }) => Promise<void>
  isCancellationRequested?: () => Promise<boolean>
  closeWriter?: () => Promise<void>
  resumeInput?: AgentResumeInput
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
  let cancellationObserved = false
  let pendingPartialText = ""
  let terminalMessageId: string | undefined

  const persistPendingPartial = () => {
    const text = pendingPartialText.slice(0, 100_000)
    if (!text || !params.turnId || session.messages.some((message) => message.id === `turn:${params.turnId}:partial`)) return
    session.messages.push({ id: `turn:${params.turnId}:partial`, turnId: params.turnId, createdAt: Date.now(), role: "assistant", content: [{ type: "text", text }] })
  }

  const cancellationRequested = async (): Promise<boolean> => {
    if (controller.signal.aborted || clientSignal?.aborted) return true
    if (params.isCancellationRequested) return params.isCancellationRequested()
    if (params.turnId) return isAgentTurnCancellationRequested(env.DB, userId, params.turnId)
    return false
  }

  const durableCancellationRequested = async (): Promise<boolean> => {
    if (params.isCancellationRequested) return params.isCancellationRequested()
    if (params.turnId) return isAgentTurnCancellationRequested(env.DB, userId, params.turnId)
    return false
  }

  const throwIfCancelled = async (): Promise<void> => {
    if (await cancellationRequested()) {
      cancellationObserved = true
      throw createAgentAbortError()
    }
  }

  const markTurn = async (
    status: "running" | "waiting_user" | "waiting_compile" | "waiting_continue" | "completed" | "failed" | "cancelled",
    details?: { code?: string; message?: string },
  ): Promise<void> => {
    if (params.onTurnStatus) {
      await params.onTurnStatus(status, details)
      return
    }
    if (!params.turnId || !params.leaseId) return
    if (status === "running") {
      await renewAgentTurnLease(env.DB, userId, params.turnId, params.leaseId).catch(() => false)
    } else if (status === "waiting_user" || status === "waiting_compile" || status === "waiting_continue") {
      await setAgentTurnWaiting(env.DB, {
        userId,
        sessionId: session.id,
        turnId: params.turnId,
        leaseId: params.leaseId,
        status,
        questionId: typeof question?.questionId === "string" ? question.questionId : null,
        resumeToken: typeof question?.resumeToken === "string"
          ? question.resumeToken
          : session.agentContinuationToken ?? null,
      }).catch(() => false)
    } else if (status === "completed" || status === "failed" || status === "cancelled") {
      await finishAgentTurn(env.DB, {
        userId,
        sessionId: session.id,
        turnId: params.turnId,
        leaseId: params.leaseId,
        status,
        terminalMessageId: terminalMessageId ?? null,
        errorCode: details?.code ?? null,
        errorMessage: details?.message ?? null,
        latestDocumentDigest: session.documentDigest ?? null,
      }).catch(() => false)
    }
    await mirrorAgentTurnOnSession(env.DB, {
      userId,
      sessionId: session.id,
      turnId: status === "completed" || status === "failed" || status === "cancelled" ? null : params.turnId,
      status,
      errorCode: details?.code ?? null,
      errorMessage: details?.message ?? null,
  }).catch(() => false)
  }

  try {
    const lastUser = [...session.messages].reverse().find((message) => message.role === "user")
    const userText = lastUser ? extractTextFromContent(lastUser.content) : ""
    const model = resolveAgentModel(modelPreference, userPlan, env)
    if (!model.ok) throw new Error(model.error)
    const modelCandidates = resolveAgentModelCandidates(modelPreference, userPlan, env)
    const { provider, modelName } = model
    await markTurn("running")
    await send({ type: "model_info", model: modelName, provider, complexity: classifyTask(userText, session.content.length, session.messages), max_steps: MAX_STEPS })

    let currentMessages = [...session.messages]
    if (params.resumeInput && !applyAgentResume(session, params.resumeInput)) {
      throw new Error("TURN_RESUME_TARGET_NOT_FOUND")
    }
    currentMessages = [...session.messages]
    const imageCache = new Map<string, { data: string; contentType: string }>()
    while (step < MAX_STEPS && session.status === "active") {
      if (await cancellationRequested()) {
        cancellationObserved = true
        if (clientSignal?.aborted || await durableCancellationRequested()) throw createAgentAbortError()
        // The local controller is also used for the hard turn deadline. That
        // is a model timeout, not a successful empty turn or a user cancel.
        throw new AgentModelError("MODEL_TIMEOUT", "The AI model took too long to respond.", { retryable: true })
      }
      step++
      const lessonsText = Array.isArray(session.lessons) && session.lessons.length > 0 ? `\n\nUSER PREFERENCES & PAST LESSONS:\n${session.lessons.join("\n")}` : ""
      const systemPrompt = `${SYSTEM_PROMPT}${lessonsText}\n\nCURRENT DOCUMENT MANIFEST (use readDocument with stable IDs for complete nodes):\n${buildDocumentManifest(session.content)}\n\nTITLE: ${session.title}\nPUBLISHING: ${JSON.stringify(session.publishing)}\nVARIABLES: ${JSON.stringify(session.variables ?? [])}\n\nUse only the native Plate operations in the tool catalog. Read before editing. Preserve untouched node fields exactly. There is no plan/build mode.`
      // Bound history before hydration so old attachments that cannot fit the
      // active request are never loaded from R2 or expanded into base64.
      const contextMessages = boundProviderMessages(currentMessages)
      const providerMessages = await hydrateImageReferences(env.DB, env.DATA_BUCKET, userId, contextMessages, imageCache, controller.signal)
      const prepared = boundProviderMessages(sanitizeMessages(providerMessages))
      const onChunk = async (chunk: StreamChunk) => {
        // Keep reasoning internally for providers that require it, but never
        // expose raw chain-of-thought to the browser.
        if (chunk.type === "text") await send({ type: chunk.type, content: chunk.content })
        if (chunk.type === "text") pendingPartialText = (pendingPartialText + chunk.content).slice(-100_000)
      }
      let response: Awaited<ReturnType<typeof streamGemini>> | null = null
      let lastProviderError: unknown = null
      for (let candidateIndex = 0; candidateIndex < modelCandidates.length && !response; candidateIndex++) {
        const candidate = modelCandidates[candidateIndex]
        validateProviderMedia(candidate.provider, prepared)
        for (let keyIndex = 0; keyIndex < candidate.apiKeys.length; keyIndex++) {
          const apiKey = candidate.apiKeys[keyIndex]
          try {
            response = candidate.provider === "gemini"
              ? await streamGemini({ provider: candidate.provider, modelName: candidate.modelName, systemPrompt, messages: prepared, tools: TOOL_DEFINITIONS, apiKey, signal: controller.signal, logger, onChunk, reasoningEffort })
              : await streamOpenAI({ provider: candidate.provider, modelName: candidate.modelName, systemPrompt, messages: prepared, tools: TOOL_DEFINITIONS, apiKey, signal: controller.signal, logger, onChunk, reasoningEffort, forceToolChoice: false })
            break
          } catch (err) {
            lastProviderError = err
            const errMsg = err instanceof Error ? err.message : String(err)
            const errStatus = (err as { status?: unknown })?.status
            const retryable = err instanceof AgentModelError
              ? err.retryable
              : errStatus === 408 || errStatus === 409 || errStatus === 429 || (typeof errStatus === "number" && errStatus >= 500)
                || /429|quota|rate limit|overloaded|unavailable|timeout|timed out/i.test(errMsg)
            if (retryable && keyIndex < candidate.apiKeys.length - 1) {
              logger.warn(`[agent] provider key ${keyIndex} failed, trying next key`, { provider: candidate.provider, model: candidate.modelName })
              continue
            }
            if (retryable && candidateIndex < modelCandidates.length - 1) {
              logger.warn("[agent] provider unavailable, trying fallback", { provider: candidate.provider, model: candidate.modelName })
              break
            }
            throw err
          }
        }
      }
      if (!response) throw lastProviderError || new Error("No provider response")
      await throwIfCancelled()
      tokens += response.usage.totalTokens

      const providerAssistantParts = [
        ...(response.reasoningText ? [{ type: "reasoning", text: response.reasoningText }] : []),
        ...(response.textContent ? [{ type: "text", text: response.textContent }] : []),
        ...response.toolCalls.map((call) => ({ type: "tool-call", toolCallId: call.id, toolName: call.name, input: call.args })),
      ]
      if (providerAssistantParts.length) {
        const persistedAssistant = {
          id: crypto.randomUUID(),
          ...(params.turnId ? { turnId: params.turnId } : {}),
          createdAt: Date.now(),
          role: "assistant" as const,
          content: providerAssistantParts.filter((part) => part.type !== "reasoning"),
        }
        if (persistedAssistant.content.length > 0) session.messages.push(persistedAssistant)
        currentMessages.push({ ...persistedAssistant, content: providerAssistantParts })
        pendingPartialText = ""
      }

      if (!response.toolCalls.length) {
        stopReason = "model_stopped"
        break
      }

      const toolResults = response.toolCalls.map((call) => {
        if (controller.signal.aborted) throw createAgentAbortError()
        const toolResult = executeTool(call.name, call.args, session, initialContent, { signal: controller.signal })
        if (toolResult.success && toolResult.toolName === "askUser") {
          const operation = toolResult.operation ?? {}
          question = {
            ...operation,
            questionId: typeof operation.questionId === "string" && operation.questionId.length > 0 ? operation.questionId : crypto.randomUUID(),
            resumeToken: typeof operation.resumeToken === "string" && operation.resumeToken.length > 0 ? operation.resumeToken : crypto.randomUUID(),
          }
        }
        if (toolResult.success && toolResult.toolName === "compileDocument") compileRequested = true
        if (toolResult.success && toolResult.toolName === "complete") completed = toolResult.operation ?? null
        return { call, toolResult }
      })
      // Keep the provider's bounded readDocument payload in memory for the
      // next model step, but persist only the operation/result summary. This
      // prevents repeated full document snapshots from growing chat history
      // while preserving enough context for the active tool-call group.
      const providerToolMessage = {
        id: crypto.randomUUID(),
        ...(params.turnId ? { turnId: params.turnId } : {}),
        createdAt: Date.now(),
        role: "tool" as const,
        content: toolResults.map(({ call, toolResult }) => ({
          type: "tool-result",
          toolCallId: call.id,
          toolName: call.name,
          output: { type: "json", value: toolResult.success ? { ok: true, operation: toolResult.operation, state: toolResult.state } : { ok: false, error: toolResult.error } },
        })),
      }
      const persistedToolMessage = {
        ...providerToolMessage,
        content: toolResults.map(({ call, toolResult }) => ({
          type: "tool-result",
          toolCallId: call.id,
          toolName: call.name,
          output: { type: "json", value: toolResult.success ? { ok: true, operation: toolResult.operation } : { ok: false, error: toolResult.error } },
        })),
      }
      session.messages.push(persistedToolMessage)
      currentMessages.push(providerToolMessage)
      await throwIfCancelled()
      await send({
        type: "operations_applied",
        operations: toolResults.filter(({ toolResult }) => toolResult.operation).map(({ toolResult }) => toolResult.operation),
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
    if (compileRequested && !session.agentContinuationToken) {
      session.agentContinuationToken = crypto.randomUUID()
      session.agentContinuationExpiresAt = Date.now() + CONTINUATION_TOKEN_TTL_MS
    }
    session.documentDigest = finalDigest
    session.updatedAt = Date.now()
    // The continuation claim serialized this resume. Once its state is durably
    // written, release the session-side lease so a waiting compile/question or
    // the next continuation can be claimed immediately instead of waiting for
    // the stale-claim timeout.
    session.agentContinuationClaimId = null
    session.agentContinuationClaimedUntil = null
    session.messages = repairToolCallOrdering(session.messages.slice(-MAX_MESSAGES))
    const completedState = completed as Record<string, unknown> | null
    if (completedState && typeof completedState.message === "string" && completedState.message.trim()) {
      terminalMessageId = crypto.randomUUID()
      session.messages.push({
        id: terminalMessageId,
        ...(params.turnId ? { turnId: params.turnId } : {}),
        createdAt: Date.now(),
        role: "assistant",
        content: [{ type: "text", text: completedState.message.trim() }],
      })
    }
    const saved = await saveSession(env.DB, userId, session, logger)
    if (!saved) {
      const persistenceMessage = "The latest agent state could not be saved. Retry this turn."
      // Never follow a failed persistence write with a success event: the
      // browser must not apply a document snapshot it cannot recover from.
      await markTurn("failed", { code: "TURN_PERSISTENCE_UNAVAILABLE", message: persistenceMessage })
      await send({ type: "error", code: "TURN_PERSISTENCE_UNAVAILABLE", message: persistenceMessage, retryable: true })
      return
    }
    // The completion marker is set while reducing provider tool calls. Cast at
    // this boundary because TypeScript cannot observe assignments performed in
    // that callback when narrowing the outer variable.
    if (completedState) {
      await markTurn("completed")
      const completedMessage = typeof completedState.message === "string" ? completedState.message : "Done."
      await send({ type: "complete", message: completedMessage, content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [], baseDigest: initialDigest, documentDigest: finalDigest, documentRevision: session.documentRevision, documentCloudVersion: session.documentCloudVersion })
    } else if (question) {
      await markTurn("waiting_user", { message: "Agent is waiting for an answer." })
      await send({ type: "question", ...(question as Record<string, unknown>) })
    } else if (compileRequested) {
      const resumeToken = session.agentContinuationToken ?? crypto.randomUUID()
      await markTurn("waiting_compile", { message: "Agent is waiting for compilation diagnostics." })
      await send({ type: "compile_request", resumeToken, content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [], baseDigest: initialDigest, documentDigest: finalDigest, documentRevision: session.documentRevision, documentCloudVersion: session.documentCloudVersion })
    } else if (continuation) {
      await markTurn("waiting_continue", { message: "Agent can continue this turn." })
      await send({ type: "continuation_available", ...continuation, content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [], baseDigest: initialDigest, documentDigest: finalDigest, documentRevision: session.documentRevision, documentCloudVersion: session.documentCloudVersion })
    } else {
      await markTurn("completed")
      await send({ type: "complete", message: "Done.", content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [], baseDigest: initialDigest, documentDigest: finalDigest, documentRevision: session.documentRevision, documentCloudVersion: session.documentCloudVersion })
    }
    await pruneSessions(env.DB, userId, userPlan)
  } catch (error) {
    const durableCancellation = await durableCancellationRequested().catch(() => false)
    if (durableCancellation) {
      // Keep already committed operations and partial assistant output. The
      // terminal turn row is marked cancelled by the supplied hook; session
      // state remains recoverable if the client disconnected mid-stream.
      session.status = "waiting"
      session.updatedAt = Date.now()
      persistPendingPartial()
      await saveSession(env.DB, userId, session, logger).catch(() => false)
      await markTurn("cancelled", { code: "TURN_CANCELLED", message: "Agent turn cancelled." }).catch(() => {})
      throw createAgentAbortError()
    }
    if (clientSignal?.aborted) {
      // EOF/disconnect is not a successful completion. Save the in-memory
      // progress for recovery, but leave the durable turn non-terminal so a
      // status query can offer retry/reconciliation.
      session.updatedAt = Date.now()
      persistPendingPartial()
      await saveSession(env.DB, userId, session, logger).catch(() => false)
      throw createAgentAbortError()
    }
    // AGENT_ABORTED from a provider call can also be produced by the local
    // hard deadline (the provider SDK receives the same controller signal).
    // Only the client signal or durable cancellation is a user cancellation;
    // an internal abort is surfaced as a recoverable model timeout.
    const modelError = error instanceof AgentModelError && error.code === "AGENT_ABORTED"
      ? new AgentModelError("MODEL_TIMEOUT", "The AI model took too long to respond.", { retryable: true })
      : normalizeAgentModelError(error)
    await markTurn("failed", { code: modelError.code, message: modelError.message }).catch(() => {})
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
    // The request wrapper closes the writer after it has serialized either a
    // success event or the terminal failure produced from a rejection.
  }
}
