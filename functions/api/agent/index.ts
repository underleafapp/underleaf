import type { Env, Session, SessionMessagePart } from "./types"
import type { Logger } from "../utils/logger"
import { getCorsHeaders } from "../utils/cors"
import { getSessionUser } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { getBudgetRetryAfter, releaseBudget, reserveBudget } from "../utils/budget"
import { compactPastDocument, extractCleanTitle, repairToolCallOrdering } from "./messages"
import { runAgentLoop } from "./run-agent"
import { readJsonBody, MAX_AGENT_BODY } from "../utils/limits"
import { claimContinuation, claimSessionWrite, commitContinuationClaim, createSession, loadSession, releaseContinuationClaim, releaseSessionWrite, saveSession } from "./session"
import { CONTINUATION_CLAIM_LEASE_MS, MAX_MESSAGES } from "./constants"
import { publishingSchema, variableSchema } from "../utils/document-validation"
import { computeAgentDocumentDigest, validateAgentContent, validateAgentState } from "./document"
import { normalizeAgentModelError, resolveAgentModel } from "./model"
import { isSupportedAttachmentContentType } from "./media"
import { hashAgentRequest, safeParseAgentRequest } from "../../../src/types/agent-protocol"
import { acquireAgentTurn, finishAgentTurn, getAgentTurn, incrementCompileAttempt, isAgentTurnCancellationRequested, mirrorAgentTurnOnSession, recordAgentEvent, startAgentTurn } from "./turns"
import { createAgentSseWriter } from "./stream"

const corsHeaders = getCorsHeaders()

const MAX_MESSAGE_LENGTH = 100000
const MAX_NODES = 500
const MAX_COMPILATION_FIXES = 3

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { request, env } = context

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  let userId: string
  let userPlan: string

  if (sessionUser) {
    userId = sessionUser.user.id
    userPlan = sessionUser.user.plan
  } else {
    return new Response(JSON.stringify({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }
  logger.setUserId(userId)

  const { limited, retryAfter } = await isRateLimited(env.DB, userId, 30, 60, "agent")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...corsHeaders },
    })
  }

  let body: {
    protocolVersion?: number
    type?: "user_message" | "answer" | "continue" | "compile_result"
    turnId?: string
    questionId?: string
    resumeToken?: string
    answer?: string
    ok?: boolean
    diagnostics?: string[]
    sessionId?: string
    draftId?: string
    message?: string
    continuationToken?: string
    content?: unknown[]
    title?: string
    publishing?: Record<string, unknown>
    variables?: unknown
    documentRevision?: number
    documentCloudVersion?: number
    documentDigest?: string
    modelPreference?: string
    reasoningEffort?: string

    attachments?: Array<{
      filename?: string
      url?: string
      contentType?: string
    }>
  }
  const parsed = await readJsonBody<typeof body>(request, MAX_AGENT_BODY)
  if (!parsed.ok) return parsed.response
  body = parsed.body

  let budgetReservation: Awaited<ReturnType<typeof reserveBudget>> | undefined
  let skipTotalSettlement = false
  let continuationClaimId: string | null = null
  let continuationSessionId: string | undefined
  let sessionWriteClaimId: string | null = null
  let turnId: string | undefined
  let turnLeaseId: string | undefined
  let durableTurn = false

  const modelPreference = body.modelPreference ?? "auto"
  const reasoningEffort = userPlan === "premium"
    ? (["low", "medium", "high"] as const).includes(body.reasoningEffort as "low" | "medium" | "high")
      ? body.reasoningEffort
      : "medium"
    : body.reasoningEffort

  const model = resolveAgentModel(modelPreference, userPlan, env)
  if (!model.ok) {
    return new Response(JSON.stringify({ error: model.error }), {
      status: model.error === "PREMIUM_REQUIRED" ? 403 : 503,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  try {
    if (body.turnId !== undefined && (typeof body.turnId !== "string" || body.turnId.length < 1 || body.turnId.length > 200)) {
      return new Response(JSON.stringify({ error: "Invalid turn ID", code: "INVALID_TURN_ID" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    logger.info("[REQUEST]", {
      provider: model.provider,
      model: model.modelName,
      userPlan, userId,
      hasContent: !!body.content?.length,
      nodeCount: body.content?.length ?? 0,
      messageBytes: typeof body.message === "string" ? new TextEncoder().encode(body.message).byteLength : 0,
      isContinuation: !!body.continuationToken,
    })

    const actionType = body.type ?? (body.continuationToken ? "continue" : "user_message")
    if (actionType === "answer") {
      if (!body.message && typeof body.answer === "string") body.message = body.answer
      if (!body.message?.trim()) {
        return new Response(JSON.stringify({ error: "answer is required", code: "ANSWER_REQUIRED" }), {
          status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      if (!body.resumeToken?.trim()) {
        return new Response(JSON.stringify({ error: "resumeToken is required", code: "RESUME_TOKEN_REQUIRED" }), {
          status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    } else if (actionType === "continue" || actionType === "compile_result") {
      if (!body.continuationToken && body.resumeToken) body.continuationToken = body.resumeToken
      if (actionType === "compile_result" && typeof body.ok !== "boolean") {
        return new Response(JSON.stringify({ error: "compile_result.ok is required", code: "COMPILE_RESULT_INVALID" }), {
          status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    }
    const isContinuationRequest = actionType === "continue" || actionType === "compile_result"
    if (isContinuationRequest && !body.sessionId) {
      return new Response(JSON.stringify({ error: "CONTINUATION_REQUIRES_SESSION" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    if (actionType === "answer" && !body.sessionId) {
      return new Response(JSON.stringify({ error: "ANSWER_REQUIRES_SESSION" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    if (isContinuationRequest && body.message?.trim()) {
      return new Response(JSON.stringify({ error: "CONTINUATION_MESSAGE_CONFLICT" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    if (!isContinuationRequest && !body.message?.trim()) {
      return new Response(JSON.stringify({ error: "message is required" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    if (body.protocolVersion === 2) {
      // Validate the v2 envelope after legacy aliases are resolved, while
      // removing fields that only existed for the compatibility request shape.
      const protocolBody: Record<string, unknown> = { ...body }
      if (actionType === "answer") {
        delete protocolBody.message
      } else if (isContinuationRequest) {
        delete protocolBody.message
        delete protocolBody.continuationToken
        protocolBody.resumeToken = body.resumeToken ?? body.continuationToken
      }
      const parsedProtocol = safeParseAgentRequest(protocolBody)
      if (!parsedProtocol.success) {
        return new Response(JSON.stringify({ error: "Invalid agent protocol request", code: "INVALID_AGENT_REQUEST" }), {
          status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    }

    // Images travel as structured attachment parts and are hydrated only for
    // the provider request. Never accept a large base64 image inside text.
    let rawMessage = body.message
    if (typeof rawMessage === "string") {
      // Strip inline base64 images
      body.message = rawMessage.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image attached separately]")
    }

    if ((body.message?.length ?? 0) > MAX_MESSAGE_LENGTH) {
      return new Response(JSON.stringify({ error: "Message exceeds " + MAX_MESSAGE_LENGTH.toLocaleString() + " character limit" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    if ((body.attachments?.length ?? 0) > 20) {
      return new Response(JSON.stringify({ error: "Too many attachments", code: "ATTACHMENT_LIMIT" }), {
        status: 413, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    for (const attachment of body.attachments ?? []) {
      if (typeof attachment.url !== "string" || !attachment.url.trim() || !isSupportedAttachmentContentType(attachment.contentType)) {
        return new Response(JSON.stringify({ error: "Unsupported or invalid attachment", code: "ATTACHMENT_UNSUPPORTED" }), {
          status: 415, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    }

    const contentValidation = validateAgentContent(body.content === undefined ? [] : body.content)
    if (!contentValidation.success) {
      return new Response(JSON.stringify({ error: contentValidation.message }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    if (body.content && body.content.length > MAX_NODES) {
      return new Response(JSON.stringify({ error: "Content array exceeds " + MAX_NODES + " item limit" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    if (body.publishing !== undefined && !publishingSchema.safeParse(body.publishing).success) {
      return new Response(JSON.stringify({ error: "Invalid publishing settings" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    if (body.variables !== undefined && !variableSchema.array().safeParse(body.variables).success) {
      return new Response(JSON.stringify({ error: "Invalid document variables" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    if (body.documentRevision !== undefined && (!Number.isInteger(body.documentRevision) || body.documentRevision < 0)) {
      return new Response(JSON.stringify({ error: "Invalid document revision" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } })
    }
    if (body.documentCloudVersion !== undefined && (!Number.isInteger(body.documentCloudVersion) || body.documentCloudVersion < 0)) {
      return new Response(JSON.stringify({ error: "Invalid document cloud version" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } })
    }
    if (body.documentDigest !== undefined && (typeof body.documentDigest !== "string" || !/^[0-9a-f]{8}$/i.test(body.documentDigest))) {
      return new Response(JSON.stringify({ error: "Invalid document digest" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } })
    }

    let session: Session
    if (isContinuationRequest) {
      continuationSessionId = body.sessionId
      continuationClaimId = await claimContinuation(env.DB, userId, body.sessionId!, body.continuationToken!)
      if (!continuationClaimId) {
        return new Response(JSON.stringify({ error: "CONTINUATION_UNAVAILABLE" }), {
          status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      const loaded = await loadSession(env.DB, userId, body.sessionId!, {
        draftId: body.draftId,
        continuationToken: body.continuationToken,
        documentRevision: body.documentRevision,
        documentCloudVersion: body.documentCloudVersion,
        documentDigest: body.documentDigest,
      }, extractCleanTitle)
      if (!loaded) {
        await releaseContinuationClaim(env.DB, userId, body.sessionId!, continuationClaimId)
        return new Response(JSON.stringify({ error: "Session not found" }), {
          status: 404, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      session = loaded
      const sessionDigest = session.documentDigest ?? computeAgentDocumentDigest({ content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [] })
      // Local revisions and cloud versions advance when streamed agent edits
      // are applied and autosaved. They therefore cannot identify a user edit
      // across a continuation: they would reject the agent's own work. The
      // digest covers every persisted document field and is the stable
      // continuation boundary.
      if (body.documentDigest && sessionDigest !== body.documentDigest) {
        await releaseContinuationClaim(env.DB, userId, body.sessionId!, continuationClaimId)
        return new Response(JSON.stringify({ error: "AGENT_DOCUMENT_STALE", message: "The document changed while the agent was paused. Start a new agent turn to review the latest content." }), {
          status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      session.agentContinuationClaimId = continuationClaimId
      session.agentContinuationClaimedUntil = Date.now() + CONTINUATION_CLAIM_LEASE_MS
      session.status = "active"
      logger.info("[CONTINUATION CLAIMED]", { sessionId: body.sessionId, claimId: continuationClaimId })
    } else if (body.sessionId) {
      const writeClaim = await claimSessionWrite(env.DB, userId, body.sessionId)
      if (writeClaim.exists && !writeClaim.claimId) {
        return new Response(JSON.stringify({ error: "SESSION_BUSY", message: "Another agent turn is already updating this session." }), {
          status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      sessionWriteClaimId = writeClaim.claimId
      // Answers resume the persisted turn; do not treat the answer text as a
      // fresh document submission or clear document revisions/digests.
      const loadBody = actionType === "answer" ? { ...body, continuationToken: body.resumeToken } : body
      const loaded = await loadSession(env.DB, userId, body.sessionId, loadBody, extractCleanTitle)
      if (loaded) {
        session = loaded
        logger.info("[SESSION RESTORED]", {
          sessionId: body.sessionId,
          existingNodes: session.content.length,
          existingMessages: session.messages.length,
          title: session.title,
          status: session.status,
        })
      } else {
        logger.info("[SESSION NOT FOUND, INITIALIZING FRESH]", { sessionId: body.sessionId })
        session = createSession(body, extractCleanTitle)
        session.id = body.sessionId
      }
    } else {
      session = createSession(body, extractCleanTitle)
    }

    // Resolve and claim the durable identity before touching history. A retry
    // must never append a second user message (or patch an answer/compile
    // result) before we discover that its turn already exists. Resume actions
    // use the active session turn when older clients omit turnId.
    turnId = body.turnId?.trim()
      || (isContinuationRequest || actionType === "answer" ? session.activeTurnId ?? undefined : undefined)
      || crypto.randomUUID()
    const prospectiveRequestHash = await hashAgentRequest({
      protocolVersion: body.protocolVersion ?? 1,
      type: body.type ?? (isContinuationRequest ? "continue" : "user_message"),
      sessionId: session.id,
      draftId: body.draftId ?? session.draftId,
      turnId,
      message: body.message ?? "",
      continuationToken: body.continuationToken ?? null,
      attachments: body.attachments ?? [],
      documentRevision: body.documentRevision,
      documentCloudVersion: body.documentCloudVersion,
      documentDigest: body.documentDigest,
      modelPreference,
      reasoningEffort,
    })
    let existingTurn: Awaited<ReturnType<typeof getAgentTurn>> = null
    let existingResumable = false
    let existingQueuedDuplicate = false
    if (body.turnId || isContinuationRequest || actionType === "answer") {
      existingTurn = await getAgentTurn(env.DB, userId, turnId)
      existingResumable = !!existingTurn && existingTurn.sessionId === session.id && (
        (actionType === "answer" && existingTurn.status === "waiting_user")
        || (actionType === "compile_result" && existingTurn.status === "waiting_compile")
        || (actionType === "continue" && existingTurn.status === "waiting_continue")
      )
      existingQueuedDuplicate = !!existingTurn
        && existingTurn.sessionId === session.id
        && existingTurn.status === "queued"
        && existingTurn.requestHash === prospectiveRequestHash
      if (existingTurn && !existingResumable && !existingQueuedDuplicate) {
        if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
        if (continuationClaimId && continuationSessionId) await releaseContinuationClaim(env.DB, userId, continuationSessionId, continuationClaimId)
        const code = existingTurn.sessionId !== session.id ? "TURN_ID_CONFLICT" : "TURN_ALREADY_EXISTS"
        return new Response(JSON.stringify({ error: code, code, turn: existingTurn }), {
          status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      const suppliedResumeToken = body.resumeToken ?? body.continuationToken
      if (existingResumable && suppliedResumeToken && existingTurn?.resumeToken && suppliedResumeToken !== existingTurn.resumeToken) {
        if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
        if (continuationClaimId && continuationSessionId) await releaseContinuationClaim(env.DB, userId, continuationSessionId, continuationClaimId)
        return new Response(JSON.stringify({ error: "RESUME_TOKEN_INVALID", code: "RESUME_TOKEN_INVALID" }), {
          status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    }

    const state = validateAgentState({ content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [] })
    if (!state.success) {
      if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
      return new Response(JSON.stringify({ error: state.message }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } })
    }
    session.content = state.data.content
    session.title = state.data.title
    session.publishing = state.data.publishing
    session.variables = state.data.variables
    // The turn base must describe the validated state that the model will
    // actually receive. Never carry a client- or session-supplied digest
    // through this boundary: a stale hint caused otherwise valid SSE events
    // to be labelled as working from a different document.
    session.documentDigest = computeAgentDocumentDigest(state.data)

    // Heal any tool-call ordering corruption that crept into the persisted
    // history — providers reject such histories outright and the corruption
    // would otherwise brick the session permanently.
    session.messages = repairToolCallOrdering(session.messages)

    // Process user message. Automatic continuations intentionally do not add a
    // synthetic user message; the original request remains the active task.
    let userMsgContent = body.message ?? ""
    if (typeof userMsgContent === "string" && userMsgContent.includes("data:image/")) {
      userMsgContent = userMsgContent.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image base64 hidden]")
    }

    // Structured answers are applied by runAgentLoop through the durable
    // questionId/resumeToken target. Keeping one resume path avoids the old
    // history walk racing or double-patching the same askUser result.

    if (!isContinuationRequest && actionType !== "answer" && !existingQueuedDuplicate) {
      session.agentContinuationToken = null
      session.agentContinuationReason = null
      session.agentContinuationCount = 0
      session.agentContinuationExpiresAt = null
      session.agentContinuationClaimId = null
      session.agentContinuationClaimedUntil = null
      session.turnIndex = (session.turnIndex ?? 0) + 1
      const fileAttachments = (body.attachments ?? []).filter((attachment) =>
        typeof attachment.url === "string"
        && attachment.url.length > 0
        && typeof attachment.contentType === "string"
        && (attachment.contentType.startsWith("image/") || attachment.contentType === "application/pdf"),
      )
      const userContent: string | SessionMessagePart[] = fileAttachments.length > 0
        ? [
            { type: "text", text: userMsgContent },
            ...fileAttachments.map((attachment) => ({
              type: attachment.contentType === "application/pdf" ? "file_ref" : "image_ref",
              url: attachment.url,
              contentType: attachment.contentType,
              filename: attachment.filename || "image",
            })),
          ]
        : userMsgContent
      session.messages.push({
        id: crypto.randomUUID(),
        ...(turnId ? { turnId } : {}),
        createdAt: Date.now(),
        role: "user",
        content: userContent,
      })
    }
    session.status = "active"

    // Trim messages — use compaction to preserve meaning instead of blind splice
    if (session.messages.length > MAX_MESSAGES) {
      session.messages = compactPastDocument(session.messages, session.content)
      // If still over limit after compaction, preserve first context message and keep the most recent turns
      if (session.messages.length > MAX_MESSAGES) {
        const first = session.messages[0]
        const recent = session.messages.slice(-(MAX_MESSAGES - 1))
        session.messages = first ? [first, ...recent] : recent
      }
    }
    // The slice above can cut into the middle of a tool-call group, leaving a
    // leading tool message (or an assistant stripped of its results) that
    // providers reject — repair the ordering. Idempotent, so running it
    // unconditionally is safe.
    session.messages = repairToolCallOrdering(session.messages)

    // Compilation fix count — resets on manual user changes
    if (body.protocolVersion !== 2 && typeof body.message === "string" && body.message.startsWith("SYSTEM: COMPILATION DIAGNOSIS")) {
      session.compilationFixCount = (session.compilationFixCount ?? 0) + 1
      if ((session.compilationFixCount ?? 0) > MAX_COMPILATION_FIXES) {
        session.status = "waiting"
        session.updatedAt = Date.now()
        await saveSession(env.DB, userId, session, logger)
        if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
        const msg = "Maximum auto-fix attempts reached. You can continue editing manually and re-run compilation."
        return new Response(`data: ${JSON.stringify({ type: "error", message: msg })}\n\n`, {
          headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", ...corsHeaders },
        })
      }
    } else if (actionType === "user_message" && body.protocolVersion !== 2 && !body.message?.startsWith("SYSTEM")) {
      // User made manual changes — reset the fix counter
      session.compilationFixCount = 0
    }

    // SYSTEM messages that aren't compilation diagnoses don't trigger agent processing
    if (body.protocolVersion !== 2 && !isContinuationRequest && typeof body.message === "string" && body.message.startsWith("SYSTEM") && !body.message.startsWith("SYSTEM: COMPILATION DIAGNOSIS")) {
      session.status = "waiting"
      session.updatedAt = Date.now()
      await saveSession(env.DB, userId, session, logger)
      if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
      return new Response(`data: ${JSON.stringify({ type: "complete", message: "System note recorded." })}\n\n`, {
        headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", ...corsHeaders },
      })
    }

    // Establish the durable turn before opening the stream. The client-supplied
    // turn ID is the idempotency key; legacy callers receive a generated ID.
    const requestHash = prospectiveRequestHash

    // Persist the pre-stream session so recovery can always find the user
    // request and any attachments even if the provider or client disconnects.
    session.activeTurnId = turnId
    session.activeTurnStatus = "queued"
    session.activeTurnErrorCode = null
    session.activeTurnErrorMessage = null
    session.activeTurnUpdatedAt = Date.now()
    if (!await saveSession(env.DB, userId, session, logger)) {
      if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
      return new Response(JSON.stringify({ error: "TURN_PERSISTENCE_UNAVAILABLE", code: "TURN_PERSISTENCE_UNAVAILABLE" }), {
        status: 503, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    const started = existingResumable
      ? { ok: true as const, created: false as const, turn: existingTurn! }
      : await startAgentTurn({
        userId,
        turnId,
        sessionId: session.id,
        draftId: session.draftId,
        requestHash,
        baseDocumentDigest: session.documentDigest,
        latestDocumentDigest: session.documentDigest,
        documentRevision: session.documentRevision,
        documentCloudVersion: session.documentCloudVersion,
        payload: { type: body.type ?? (isContinuationRequest ? "continue" : "user_message"), messageLength: body.message?.length ?? 0 },
      }, env.DB)
    if (!started.ok) {
      if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
      const conflict = started.reason === "session_busy" ? "SESSION_BUSY" : "TURN_ID_CONFLICT"
      return new Response(JSON.stringify({ error: conflict, code: conflict, turn: started.turn }), {
        status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    const resumableTurn = !started.created && (
      (actionType === "answer" && started.turn.status === "waiting_user")
      || (actionType === "compile_result" && started.turn.status === "waiting_compile")
      || (actionType === "continue" && started.turn.status === "waiting_continue")
    )
    if (!started.created && started.turn.status !== "queued" && !resumableTurn) {
      if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
      return new Response(JSON.stringify({ error: "TURN_ALREADY_EXISTS", code: "TURN_ALREADY_EXISTS", turn: started.turn }), {
        status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    const acquired = await acquireAgentTurn(
      env.DB,
      userId,
      session.id,
      turnId,
      crypto.randomUUID(),
      Date.now(),
      undefined,
      body.resumeToken ?? body.continuationToken,
    )
    if (!acquired.ok) {
      if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
      const code = acquired.reason === "busy" ? "SESSION_BUSY" : "TURN_UNAVAILABLE"
      return new Response(JSON.stringify({ error: code, code, turn: acquired.turn }), {
        status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    turnLeaseId = acquired.leaseId
    durableTurn = true

    // Compilation results are resumes of the same durable turn. Count the
    // attempt atomically while holding its lease so retries and multiple tabs
    // cannot bypass the three-attempt safety limit.
    if (actionType === "compile_result") {
      const attempt = await incrementCompileAttempt(env.DB, userId, session.id, turnId, turnLeaseId, MAX_COMPILATION_FIXES)
      if (attempt === null) {
        await finishAgentTurn(env.DB, {
          userId,
          sessionId: session.id,
          turnId,
          leaseId: turnLeaseId,
          status: "failed",
          errorCode: "COMPILE_ATTEMPTS_EXHAUSTED",
          errorMessage: "Maximum compilation attempts reached.",
        }).catch(() => false)
        await mirrorAgentTurnOnSession(env.DB, {
          userId,
          sessionId: session.id,
          turnId: null,
          status: "failed",
          errorCode: "COMPILE_ATTEMPTS_EXHAUSTED",
          errorMessage: "Maximum compilation attempts reached.",
        }).catch(() => false)
        if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
        if (continuationClaimId) await releaseContinuationClaim(env.DB, userId, session.id, continuationClaimId)
        return new Response(JSON.stringify({ error: "COMPILE_ATTEMPTS_EXHAUSTED", code: "COMPILE_ATTEMPTS_EXHAUSTED" }), {
          status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      session.compilationFixCount = attempt
    }

    budgetReservation = await reserveBudget(env, userPlan, userId)
    if (budgetReservation.failure) {
      const premiumPaidFallback = userPlan === "premium"
        && budgetReservation.failure === "total"
        && budgetReservation.userReserved

      if (premiumPaidFallback) {
        // Premium usage doesn't draw from the promotional total pool
        skipTotalSettlement = true
      } else {
        await releaseBudget(env, budgetReservation, userPlan, userId)
        if (durableTurn && turnId && turnLeaseId) {
          await finishAgentTurn(env.DB, {
            userId,
            sessionId: session.id,
            turnId,
            leaseId: turnLeaseId,
            status: "failed",
            errorCode: "BUDGET_EXHAUSTED",
            errorMessage: "AI usage budget is exhausted.",
          }).catch(() => false)
          await mirrorAgentTurnOnSession(env.DB, {
            userId,
            sessionId: session.id,
            turnId: null,
            status: "failed",
            errorCode: "BUDGET_EXHAUSTED",
            errorMessage: "AI usage budget is exhausted.",
          }).catch(() => false)
        }
        if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
        if (continuationClaimId) {
          await releaseContinuationClaim(env.DB, userId, body.sessionId!, continuationClaimId)
        }
        const weekly = budgetReservation.failure === "user-weekly"
        const retryAfter = getBudgetRetryAfter(userPlan, weekly)
        const reason = budgetReservation.failure === "user" || weekly
          ? userPlan === "free" ? "user_limit_free" : "user_limit_premium"
          : "high_demand"
        const message = reason === "user_limit_free"
          ? "You've reached your AI limit. Your daily limit resets at midnight; your weekly limit resets on Monday."
          : reason === "user_limit_premium"
            ? "You've reached your AI limit. Daily usage resets at midnight; the weekly limit resets on Monday."
            : "AI is unavailable for today because of high usage. Please try again later."
        return new Response(JSON.stringify({ error: "BUDGET_EXHAUSTED", reason, message, retryAfter }), {
          status: 402,
          headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter), ...corsHeaders },
        })
      }
    }

    if (continuationClaimId) {
      if (!await commitContinuationClaim(env.DB, userId, body.sessionId!, continuationClaimId)) {
        await releaseContinuationClaim(env.DB, userId, body.sessionId!, continuationClaimId)
        if (budgetReservation) await releaseBudget(env, budgetReservation, userPlan, userId)
        if (turnId && turnLeaseId) {
          await finishAgentTurn(env.DB, {
            userId,
            sessionId: session.id,
            turnId,
            leaseId: turnLeaseId,
            status: "failed",
            errorCode: "CONTINUATION_UNAVAILABLE",
            errorMessage: "The continuation could not be claimed.",
          }).catch(() => false)
          await mirrorAgentTurnOnSession(env.DB, {
            userId,
            sessionId: session.id,
            turnId: null,
            status: "failed",
            errorCode: "CONTINUATION_UNAVAILABLE",
            errorMessage: "The continuation could not be claimed.",
          }).catch(() => false)
        }
        return new Response(JSON.stringify({ error: "CONTINUATION_UNAVAILABLE" }), {
          status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      session.agentContinuationCount = 1
    }

    // Create SSE stream
    const { readable, writable } = new TransformStream()
    const writer = writable.getWriter()
    const ownedSse = createAgentSseWriter(writer, { sessionId: session.id, turnId: turnId ?? "" }, (error) => {
      logger.warn("[agent] SSE writer failed", { error, sessionId: session.id, turnId })
    }, async (event) => {
      if (turnId && turnLeaseId) {
        await recordAgentEvent(env.DB, userId, turnId, turnLeaseId, event.eventId).catch(() => false)
      }
    })
    const send = ownedSse.send

    // Queue the acknowledgement without waiting for the client to begin
    // consuming the response. Waiting here can deadlock a TransformStream:
    // the first write is allowed to apply backpressure until the Response is
    // returned, while the handler cannot return until this await resolves.
    void send({ type: "turn_started" }).catch(() => {})

    const closeWriter = ownedSse.close

    const heartbeatId = setInterval(() => {
      void send({ type: "heartbeat" }).catch(() => { logger.warn("[agent] heartbeat send failed") })
    }, 15_000)

    context.waitUntil(
      runAgentLoop({
        env,
        session,
        userId,
        send,
        writer,
        userPlan,
        logger,
        modelPreference,
        reasoningEffort,
        budgetReservation,
        skipTotalSettlement,
        clientSignal: request.signal,
        turnId,
        leaseId: turnLeaseId,
        closeWriter,
        resumeInput: actionType === "answer"
          ? { type: "answer", questionId: body.questionId, resumeToken: body.resumeToken ?? "", answer: body.message ?? body.answer ?? "" }
          : actionType === "compile_result"
            ? { type: "compile_result", resumeToken: body.resumeToken ?? body.continuationToken ?? "", ok: body.ok === true, diagnostics: Array.isArray(body.diagnostics) ? body.diagnostics : [] }
            : undefined,
      }).catch(async (err: Error) => {
        if (err.message === "AGENT_ABORTED") {
          logger.info("[AGENT ABORTED — client disconnected]")
          if (turnId && await isAgentTurnCancellationRequested(env.DB, userId, turnId).catch(() => false)) {
            await send({ type: "cancelled", message: "Agent turn cancelled." }).catch(() => {})
          }
          await closeWriter()
          return
        }
        logger.error("Agent loop error", { error: err, userPlan, sessionId: session.id })
        try {
          const normalized = normalizeAgentModelError(err)
          let errMsg = normalized.message
          let retryAfter: number | null = null
          const errStatus = normalized.status
          // Cloudflare edge errors (520-527) mean the provider's backend
          // timed out or went down mid-request — transient, retry shortly.
          const isCloudflareEdgeError = (errStatus !== undefined && errStatus >= 520 && errStatus <= 527)
            || /"code":52[0-7]/.test(err.message ?? "")
          if (normalized.code === "MODEL_RATE_LIMITED") {
            retryAfter = 30
          } else if (normalized.code === "MODEL_UNAVAILABLE") {
            retryAfter = 15
          } else if (normalized.code === "MODEL_TIMEOUT") {
            retryAfter = 30
          } else if (isCloudflareEdgeError) {
            retryAfter = 15
          } else {
            retryAfter = null
          }
          await send({ type: "error", code: normalized.code, message: errMsg, retryAfter, retryable: normalized.retryable }).catch(() => { logger.warn("[agent] failed to send error to client") })
        } catch {}
        await closeWriter()
      }).finally(async () => {
        clearInterval(heartbeatId)
        await closeWriter()
        if (sessionWriteClaimId) {
          await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId).catch((releaseError) => {
            logger.warn("[agent] failed to release session write claim", { error: releaseError, sessionId: session.id })
          })
        }
      })
    )

    return new Response(readable, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        ...corsHeaders,
      },
    })

  } catch (err: unknown) {
    logger.error("Agent API error", { error: err, userPlan })
    if (continuationClaimId && continuationSessionId) {
      await releaseContinuationClaim(env.DB, userId, continuationSessionId, continuationClaimId).catch(() => {
        logger.warn("[agent] failed to release continuation claim after request setup error")
      })
    }
    if (budgetReservation) {
      await releaseBudget(env, budgetReservation, userPlan, userId).catch(() => {
        logger.warn("[agent] failed to release budget after request setup error")
      })
    }
    if (sessionWriteClaimId && continuationSessionId === undefined) {
      await releaseSessionWrite(env.DB, userId, body.sessionId ?? "", sessionWriteClaimId).catch(() => {
        logger.warn("[agent] failed to release session write claim after request setup error")
      })
    }
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }
}
