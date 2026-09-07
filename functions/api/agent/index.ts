import type { Env } from "./types"
import type { Logger } from "../utils/logger"
import { getCorsHeaders } from "../utils/cors"
import { getSessionUser } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { reserveBudget, releaseBudget, getBudgetRetryAfter } from "../utils/budget"
import { readJsonBody, MAX_AGENT_BODY } from "../utils/limits"
import { generateConversationTitle, insertChatMessageV3 } from "./messages"
import { runAgentTurnWorker } from "./run-agent"
import { resolveAgentModel } from "./model"
import { isSupportedAttachmentContentType } from "./media"
import {
  AGENT_PROTOCOL_VERSION,
  computeAgentInputHash,
  safeParseAgentRequest,
  type AgentRequest,
} from "../../../src/types/agent-protocol"
import {
  getAgentTurn,
  getSessionTurn,
  finishAgentTurn,
  resumeAgentTurn,
  startAgentTurn,
} from "./turns"
import { getSessionV3 } from "./session"
import { createAgentSseWriter } from "./stream"

const corsHeaders = getCorsHeaders()

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context
  const logger = (context.data as any).logger as Logger

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const rateLimit = await isRateLimited(env.DB, ip, 60, 60, "agent")
  if (rateLimit.limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter: rateLimit.retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(rateLimit.retryAfter ?? 60), ...corsHeaders },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser?.user?.id) {
    return new Response(JSON.stringify({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  const userId = sessionUser.user.id
  const userPlan = (sessionUser.user as any).plan ?? "free"

  const rawJson = await readJsonBody<Record<string, unknown>>(request, MAX_AGENT_BODY)
  if (!rawJson.ok) {
    return new Response(JSON.stringify({ error: "Empty or oversized request payload", code: "PAYLOAD_TOO_LARGE" }), {
      status: 413,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  // Strict Protocol V3 parsing
  const parsedRequest = safeParseAgentRequest(rawJson.body)
  if (!parsedRequest.success) {
    const rawObj = rawJson.body as Record<string, unknown> | null
    const versionMismatch = rawObj && typeof rawObj === "object" && rawObj.protocolVersion !== AGENT_PROTOCOL_VERSION
    return new Response(JSON.stringify({
      error: versionMismatch
        ? `Unsupported agent protocol version: expected ${AGENT_PROTOCOL_VERSION}`
        : "Invalid agent request payload",
      code: versionMismatch ? "AGENT_PROTOCOL_UNSUPPORTED" : "INVALID_AGENT_REQUEST",
      details: parsedRequest.error.issues,
    }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  const req: AgentRequest = parsedRequest.data

  // Verify attachment URLs and content types if start request
  if (req.type === "start") {
    for (const attachment of req.attachments) {
      if (!isSupportedAttachmentContentType(attachment.contentType)) {
        return new Response(JSON.stringify({
          error: `Unsupported attachment content type: ${attachment.contentType}`,
          code: "ATTACHMENT_UNSUPPORTED",
        }), {
          status: 415,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    }
  }

  // Resolve model
  const modelPreference = req.type === "start" ? (req.modelPreference ?? "auto") : "auto"
  const reasoningEffort = req.type === "start" ? req.reasoningEffort : undefined
  const resolvedModel = resolveAgentModel(modelPreference, userPlan, env)
  if (!resolvedModel.ok) {
    return new Response(JSON.stringify({ error: resolvedModel.error }), {
      status: resolvedModel.error === "PREMIUM_REQUIRED" ? 403 : 503,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  let turnId = req.turnId
  let sessionId = req.sessionId
  let draftId = req.draftId

  // Helper to safely reserve budget after idempotency/resume validation
  const performBudgetReservation = async (): Promise<{
    reservation?: Awaited<ReturnType<typeof reserveBudget>>
    response?: Response
  }> => {
    let reservation: Awaited<ReturnType<typeof reserveBudget>>
    try {
      reservation = await reserveBudget(env, userPlan, userId, 50_000)
    } catch (err: unknown) {
      return {
        response: new Response(JSON.stringify({
          error: "AI usage budget exhausted",
          code: "BUDGET_EXHAUSTED",
        }), {
          status: 402,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        }),
      }
    }

    if (reservation.failure) {
      const premiumPaidFallback = userPlan === "premium"
        && reservation.failure === "total"
        && reservation.userReserved
      if (!premiumPaidFallback) {
        try {
          await releaseBudget(env, reservation, userPlan, userId)
        } catch {}
        const weekly = reservation.failure === "user-weekly"
        const retryAfter = getBudgetRetryAfter(userPlan, weekly)
        return {
          response: new Response(JSON.stringify({
            error: "AI usage budget exhausted",
            code: "BUDGET_EXHAUSTED",
            retryAfter,
          }), {
            status: 402,
            headers: {
              "Content-Type": "application/json",
              "Retry-After": String(retryAfter),
              ...corsHeaders,
            },
          }),
        }
      }
    }

    return { reservation }
  }

  const safelyReleaseBudget = async (reservation: Awaited<ReturnType<typeof reserveBudget>>): Promise<void> => {
    try {
      await releaseBudget(env, reservation, userPlan, userId)
    } catch {}
  }

  if (req.type === "start") {
    // Server-computed input hash for idempotency
    const inputHash = await computeAgentInputHash({
      draftId: req.draftId,
      message: req.message,
      attachments: req.attachments,
      baseDigest: req.baseDigest,
      savedDraftVersion: req.savedDraftVersion,
      modelPreference: req.modelPreference,
      reasoningEffort: req.reasoningEffort,
    })

    const title = generateConversationTitle(req.message)
    const initialUserMessageId = crypto.randomUUID()

    // Fast-path idempotent retries before reserving any budget. The guarded
    // start below repeats this check to close the concurrent-request race.
    const existingTurn = await getAgentTurn(env.DB, userId, req.turnId)
    if (existingTurn) {
      if (existingTurn.inputHash !== inputHash) {
        return new Response(JSON.stringify({
          error: "A turn with this turnId already exists with a different request payload.",
          code: "IDEMPOTENCY_MISMATCH",
        }), {
          status: 409,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      return new Response(JSON.stringify({
        protocolVersion: AGENT_PROTOCOL_VERSION,
        sessionId: existingTurn.sessionId,
        turnId: existingTurn.turnId,
        draftId: existingTurn.draftId,
        status: existingTurn.status,
        acknowledged: Boolean(existingTurn.acknowledgedAt),
        created: false,
        turn: existingTurn,
      }), {
        status: 200,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    // Reserve before creating durable active state. Duplicate/busy races release
    // this reservation below, while a successful create transfers ownership to
    // the worker's settlement finally block.
    const { reservation: budgetReservation, response: budgetErrorResponse } = await performBudgetReservation()
    if (budgetErrorResponse || !budgetReservation) {
      return budgetErrorResponse ?? new Response(JSON.stringify({ error: "Unable to reserve AI usage budget", code: "BUDGET_UNAVAILABLE" }), {
        status: 503,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    let startResult: Awaited<ReturnType<typeof startAgentTurn>>
    try {
      startResult = await startAgentTurn(env.DB, {
        userId,
        turnId: req.turnId,
        sessionId: req.sessionId,
        draftId: req.draftId,
        inputHash,
        baseDraftVersion: req.savedDraftVersion,
        baseDraftDigest: req.baseDigest,
        conversationTitle: title,
        initialUserMessage: {
          id: initialUserMessageId,
          content: req.message,
        },
      })
    } catch (error) {
      await safelyReleaseBudget(budgetReservation)
      throw error
    }

    if (!startResult.ok) {
      await safelyReleaseBudget(budgetReservation)
      if (startResult.reason === "idempotency_mismatch") {
        return new Response(JSON.stringify({
          error: "A turn with this turnId already exists with a different request payload.",
          code: "IDEMPOTENCY_MISMATCH",
        }), {
          status: 409,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      if (startResult.reason === "session_draft_mismatch") {
        return new Response(JSON.stringify({
          error: "This session is already bound to a different draft.",
          code: "SESSION_DRAFT_MISMATCH",
        }), {
          status: 400,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      return new Response(JSON.stringify({
        error: "Another agent turn is already active on this session.",
        code: "SESSION_BUSY",
        activeTurn: startResult.turn,
      }), {
        status: 409,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    // Idempotent retry: turn already exists with identical inputHash! Return current turn state without launching duplicate worker
    if (!startResult.created) {
      await safelyReleaseBudget(budgetReservation)
      return new Response(JSON.stringify({
        protocolVersion: AGENT_PROTOCOL_VERSION,
        sessionId: startResult.turn.sessionId,
        turnId: startResult.turn.turnId,
        draftId: startResult.turn.draftId,
        status: startResult.turn.status,
        acknowledged: Boolean(startResult.turn.acknowledgedAt),
        created: false,
        turn: startResult.turn,
      }), {
        status: 200,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    // Set up SSE Stream
    const { readable, writable } = new TransformStream()
    const sseWriter = createAgentSseWriter(writable.getWriter(), { sessionId, turnId }, 0)

    const sessionRow = await getSessionV3(env.DB, userId, sessionId)
    const providerContextRef = sessionRow?.providerContextRef

    // Background execution via context.waitUntil
    context.waitUntil(
      runAgentTurnWorker({
        env,
        userId,
        userPlan,
        sessionId,
        turnId,
        draftId,
        modelPreference,
        reasoningEffort,
        writer: sseWriter,
        logger,
        budgetReservation,
        initialSnapshot: req.document,
        baseDraftVersion: req.savedDraftVersion,
        baseDraftDigest: req.baseDigest,
        userPrompt: req.message,
        attachments: req.attachments,
        providerContextRef,
      }),
    )

    return new Response(readable, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
        ...corsHeaders,
      },
    })
  }

  // Resuming waiting turn (answer, compile_result, continue)
  const existingTurn = await getSessionTurn(env.DB, userId, sessionId, turnId)
  if (!existingTurn) {
    return new Response(JSON.stringify({ error: "Turn not found", code: "TURN_NOT_FOUND" }), {
      status: 404,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  // Reserve before consuming the one-shot resume token. A rejected reservation
  // leaves the authoritative waiting state intact so the user can retry later.
  const { reservation: budgetReservation, response: budgetErrorResponse } = await performBudgetReservation()
  if (budgetErrorResponse || !budgetReservation) {
    return budgetErrorResponse ?? new Response(JSON.stringify({ error: "Unable to reserve AI usage budget", code: "BUDGET_UNAVAILABLE" }), {
      status: 503,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  const resumeResult = await resumeAgentTurn(env.DB, {
    userId,
    sessionId,
    turnId,
    resumeToken: req.resumeToken,
    resumeKind: req.type,
  })

  if (!resumeResult.ok) {
    await safelyReleaseBudget(budgetReservation)
    return new Response(JSON.stringify({
      error: "Unable to resume turn with provided resumeToken",
      code: resumeResult.reason === "token_mismatch" ? "RESUME_TOKEN_INVALID" : "INVALID_RESUME_STATE",
    }), {
      status: 409,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  // If answer: record user answer message in visible messages
  if (req.type === "answer") {
    try {
      await insertChatMessageV3(env.DB, {
        userId,
        id: crypto.randomUUID(),
        sessionId,
        turnId,
        role: "user",
        displayKind: "text",
        content: req.answer,
      })
    } catch (error) {
      await finishAgentTurn(env.DB, {
        userId,
        sessionId,
        turnId,
        status: "failed",
        errorCode: "RESUME_MESSAGE_WRITE_FAILED",
        errorMessage: "Could not persist the answer used to resume this turn.",
      }).catch(() => false)
      await safelyReleaseBudget(budgetReservation)
      throw error
    }
  }

  const { readable, writable } = new TransformStream()
  // Monotonic sequence continues from existingTurn.lastEventId
  const sseWriter = createAgentSseWriter(writable.getWriter(), { sessionId, turnId }, existingTurn.lastEventId)

  const sessionRow = await getSessionV3(env.DB, userId, sessionId)
  const providerContextRef = sessionRow?.providerContextRef

  const resumeInput = req.type === "answer"
    ? { type: "answer" as const, questionId: req.questionId, resumeToken: req.resumeToken, answer: req.answer }
    : req.type === "compile_result"
      ? { type: "compile_result" as const, resumeToken: req.resumeToken, ok: req.ok, diagnostics: req.diagnostics }
      : { type: "continue" as const, resumeToken: req.resumeToken }

  context.waitUntil(
    runAgentTurnWorker({
      env,
      userId,
      userPlan,
      sessionId,
      turnId,
      draftId,
      modelPreference,
      reasoningEffort,
      writer: sseWriter,
      logger,
      budgetReservation,
      resumeInput,
      baseDraftVersion: existingTurn.baseDraftVersion,
      baseDraftDigest: existingTurn.baseDraftDigest,
      providerContextRef,
    }),
  )

  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
      ...corsHeaders,
    },
  })
}
