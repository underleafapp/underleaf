import type { Env, Session, SessionMessagePart } from "./types"
import { OPENAI_MODELS_LIST, GEMINI_MODELS_LIST, DEEPSEEK_MODELS_LIST, PREMIUM_AGENT_MODEL } from "./types"
import type { Logger } from "../utils/logger"
import { getCorsHeaders } from "../utils/cors"
import { getSessionUser } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { getBudgetRetryAfter, releaseBudget, reserveBudget } from "../utils/budget"
import { extractCleanTitle, repairToolCallOrdering } from "./messages"
import { runAgentLoop } from "./run-agent"
import { readJsonBody, MAX_AGENT_BODY } from "../utils/limits"
import { claimContinuation, claimSessionWrite, commitContinuationClaim, createSession, loadSession, releaseContinuationClaim, releaseSessionWrite, saveSession } from "./session"
import { CONTINUATION_CLAIM_LEASE_MS, MAX_MESSAGES } from "./constants"
import { publishingSchema, variableSchema } from "../utils/document-validation"
import { computeAgentDocumentDigest, validateAgentContent, validateAgentState } from "./document"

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
    userId = request.headers.get("x-user-id")
    if (!userId) {
      return new Response(JSON.stringify({ error: "Missing x-user-id header" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    return new Response(JSON.stringify({ error: "ACCOUNT_REQUIRED" }), {
      status: 403,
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
      text?: string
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

  const geminiApiKeys = typeof env.GEMINI_API_KEYS === "string"
    ? env.GEMINI_API_KEYS.split(",").map(k => k.trim()).filter(Boolean)
    : env.GEMINI_API_KEY ? [env.GEMINI_API_KEY] : []
  const openAiApiKeys = typeof env.OPENAI_API_KEYS === "string"
    ? env.OPENAI_API_KEYS.split(",").map(k => k.trim()).filter(Boolean)
    : env.OPENAI_API_KEY ? [env.OPENAI_API_KEY] : []
  const modelPreference = body.modelPreference ?? "auto"
  const reasoningEffort = userPlan === "premium"
    ? (["low", "medium", "high"] as const).includes(body.reasoningEffort as "low" | "medium" | "high")
      ? body.reasoningEffort
      : "medium"
    : body.reasoningEffort

  if (modelPreference === "auto") {
    // Premium agent chat is pinned to Luna. Free users retain provider auto-routing.
    const hasUsableKey = userPlan === "premium"
      ? openAiApiKeys.length > 0
      : openAiApiKeys.length > 0 || geminiApiKeys.length > 0
    if (!hasUsableKey) {
      return new Response(JSON.stringify({ error: "MODEL_UNAVAILABLE" }), {
        status: 503,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
  } else {
    const isOpenAIModel = OPENAI_MODELS_LIST.includes(modelPreference)
    const isGeminiModel = GEMINI_MODELS_LIST.includes(modelPreference)
    const isDeepSeekModel = DEEPSEEK_MODELS_LIST.includes(modelPreference)
    if (userPlan === "premium" && modelPreference !== PREMIUM_AGENT_MODEL) {
      return new Response(JSON.stringify({ error: "MODEL_UNAVAILABLE" }), {
        status: 503,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
    if (isOpenAIModel) {
      if (modelPreference === PREMIUM_AGENT_MODEL && userPlan !== "premium") {
        return new Response(JSON.stringify({ error: "PREMIUM_REQUIRED" }), {
          status: 403,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      if (!openAiApiKeys.length) {
        return new Response(JSON.stringify({ error: "MODEL_UNAVAILABLE" }), {
          status: 503,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    } else if (isGeminiModel) {
      if (!geminiApiKeys.length) {
        return new Response(JSON.stringify({ error: "MODEL_UNAVAILABLE" }), {
          status: 503,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    } else if (isDeepSeekModel) {
      return new Response(JSON.stringify({ error: "MODEL_UNAVAILABLE" }), {
        status: 503,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }
  }

  try {
    logger.info("[REQUEST]", {
      geminiKeyCount: geminiApiKeys.length,
      openAiKeyCount: openAiApiKeys.length,
      userPlan, userId,
      hasContent: !!body.content?.length,
      nodeCount: body.content?.length ?? 0,
      messagePreview: body.message?.slice(0, 200),
      isContinuation: !!body.continuationToken,
    })

    const isContinuationRequest = typeof body.continuationToken === "string" && body.continuationToken.length > 0
    if (isContinuationRequest && !body.sessionId) {
      return new Response(JSON.stringify({ error: "CONTINUATION_REQUIRES_SESSION" }), {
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

    // Strip base64 images from the message — OCR text + description are sufficient
    let rawMessage = body.message
    if (typeof rawMessage === "string") {
      // Strip inline base64 images
      const base64Stripped = rawMessage.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image description/OCR provided in node data]")
      // Strip long base64-like strings that aren't caught by the above (e.g. from attachments)
      const cleaned = base64Stripped.replace(/[a-zA-Z0-9+/=]{200,}/g, (match) => {
        if (/^[a-zA-Z0-9+/=]+$/.test(match) && match.length % 4 === 0) {
          return "[base64 data stripped]"
        }
        return match
      })
      body.message = cleaned
    }

    if ((body.message?.length ?? 0) > MAX_MESSAGE_LENGTH) {
      return new Response(JSON.stringify({ error: "Message exceeds " + MAX_MESSAGE_LENGTH.toLocaleString() + " character limit" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    const MAX_ATTACHMENT_TEXT = 20000
    if ((body.message?.length ?? 0) > MAX_ATTACHMENT_TEXT) {
      body.message = body.message!.slice(0, MAX_ATTACHMENT_TEXT) + "\n\n[... remaining attachment text truncated to " + MAX_ATTACHMENT_TEXT.toLocaleString() + " characters ...]"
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
    if (body.documentCloudVersion !== undefined && (!Number.isInteger(body.documentCloudVersion) || body.documentCloudVersion < 1)) {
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
      const revisionStale = session.documentRevision !== undefined
        && body.documentRevision !== undefined
        && session.documentRevision !== body.documentRevision
      const cloudVersionStale = session.documentCloudVersion !== undefined
        && body.documentCloudVersion !== undefined
        && session.documentCloudVersion !== body.documentCloudVersion
      if ((body.documentDigest && sessionDigest !== body.documentDigest) || revisionStale || cloudVersionStale) {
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
      const loaded = await loadSession(env.DB, userId, body.sessionId, body, extractCleanTitle)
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

    const state = validateAgentState({ content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [] })
    if (!state.success) {
      if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
      return new Response(JSON.stringify({ error: state.message }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } })
    }
    session.content = state.data.content
    session.title = state.data.title
    session.publishing = state.data.publishing
    session.variables = state.data.variables

    // Heal any tool-call ordering corruption that crept into the persisted
    // history — providers reject such histories outright and the corruption
    // would otherwise brick the session permanently. Runs before the askUser
    // injection below so its terminal-question walk sees clean history.
    session.messages = repairToolCallOrdering(session.messages)

    // Process user message. Automatic continuations intentionally do not add a
    // synthetic user message; the original request remains the active task.
    let userMsgContent = body.message ?? ""
    if (typeof userMsgContent === "string" && userMsgContent.includes("data:image/")) {
      userMsgContent = userMsgContent.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image base64 hidden]")
    }

    // Inject askUser answers — the question being answered must be the ACTIVE
    // one: the last non-tool, non-SYSTEM message in history has to be the
    // assistant message that asked it. Anything after the question (later
    // turns, follow-up messages) means it is stale — answering it would tear
    // its tool-result away from its assistant and permanently brick the
    // session (providers reject the resulting ordering). The answer is written
    // IN PLACE so the tool-result stays directly after its assistant.
    if (body.sessionId && !isContinuationRequest) {
      let askUserIndex = -1
      for (let i = session.messages.length - 1; i >= 0; i--) {
        const msg = session.messages[i]
        // Trailing tool results and SYSTEM notes are transparent to the walk.
        if (msg?.role === "tool" && Array.isArray(msg.content)) continue
        if (msg?.role === "user" && typeof msg.content === "string" && msg.content.startsWith("SYSTEM")) continue
        if (msg?.role === "assistant" && Array.isArray(msg.content)) askUserIndex = i
        break
      }

      if (askUserIndex >= 0) {
        const askUserMsg = session.messages[askUserIndex]
        const askUserParts = Array.isArray(askUserMsg.content) ? askUserMsg.content : []

        const isAskUserResult = (p: any, tcId: string, qId?: string): boolean =>
          p && typeof p === "object" && p.type === "tool-result" &&
          ((p.toolCallId || p.id) === tcId || (qId && p.output?.value?.questionId === qId))

        // Find the first askUser tool-call in that message that is not already
        // answered (answered = a later tool-result with a matching id/question
        // whose status is "answered").
        let target: { tcId: string; qId?: string; args: Record<string, unknown> } | undefined
        for (const part of askUserParts) {
          if (!part || typeof part !== "object" || part.type !== "tool-call" || part.toolName !== "askUser") continue
          const args = (part.input ?? part.args ?? {}) as Record<string, unknown>
          const tcId = part.toolCallId as string | undefined
          if (!tcId) continue
          const qId = args.questionId as string | undefined
          const answered = session.messages.some((m, j) => {
            if (j <= askUserIndex || m?.role !== "tool" || !Array.isArray(m.content)) return false
            return m.content.some((p: any) => isAskUserResult(p, tcId, qId) && p.output?.value?.status === "answered")
          })
          if (!answered) {
            target = { tcId, qId, args }
            break
          }
        }

        if (target) {
          const { tcId, qId, args } = target
          const answerPart = {
            type: "tool-result",
            toolCallId: tcId,
            toolName: "askUser",
            output: {
              type: "json",
              value: {
                status: "answered",
                question: (args.question as string) || "",
                answer: userMsgContent,
                ...(qId ? { questionId: qId } : {}),
              },
            },
          }
          // Update the existing tool result in place (same position, right
          // after its assistant). If it is missing (defensive), insert the
          // answered result immediately after the assistant — never at the
          // end of the history.
          let patched = false
          for (let j = askUserIndex + 1; j < session.messages.length; j++) {
            const m = session.messages[j]
            if (m?.role !== "tool" || !Array.isArray(m.content)) continue
            const updated = m.content.map((p: any) => isAskUserResult(p, tcId, qId) ? answerPart : p)
            if (updated.some((p: any, k: number) => p !== m.content[k])) {
              session.messages[j] = { ...m, content: updated }
              patched = true
              break
            }
          }
          if (!patched) {
            session.messages.splice(askUserIndex + 1, 0, { role: "tool", content: [answerPart] })
          }
        }
      }
    }

    if (!isContinuationRequest) {
      session.agentContinuationToken = null
      session.agentContinuationReason = null
      session.agentContinuationCount = 0
      session.agentContinuationExpiresAt = null
      session.agentContinuationClaimId = null
      session.agentContinuationClaimedUntil = null
      session.turnIndex = (session.turnIndex ?? 0) + 1
      const imageAttachments = (body.attachments ?? []).filter((attachment) =>
        typeof attachment.url === "string"
        && attachment.url.length > 0
        && typeof attachment.contentType === "string"
        && attachment.contentType.startsWith("image/"),
      )
      const userContent: string | SessionMessagePart[] = imageAttachments.length > 0
        ? [
            { type: "text", text: userMsgContent },
            ...imageAttachments.map((attachment) => ({
              type: "image_ref",
              url: attachment.url,
              contentType: attachment.contentType,
              filename: attachment.filename || "image",
            })),
          ]
        : userMsgContent
      session.messages.push({ role: "user", content: userContent })
    }
    session.status = "active"

    // Trim messages — use compaction to preserve meaning instead of blind splice
    if (session.messages.length > MAX_MESSAGES) {
      session.messages = session.messages.slice(-MAX_MESSAGES)
      session.messages.push({
        role: "user",
        content: "SYSTEM: Messages were compacted to stay within the " + MAX_MESSAGES + "-message limit.",
      })
      // If still over limit after compaction, force trim oldest non-essential messages
      if (session.messages.length > MAX_MESSAGES) {
        const excess = session.messages.length - MAX_MESSAGES
        const userMsgCount = session.messages.filter(m => m.role === "user" && typeof m.content === "string" && !m.content.startsWith("SYSTEM")).length
        const trimTarget = Math.min(excess, Math.max(0, userMsgCount - 2))
        let trimmed = 0
        for (let i = session.messages.length - 1; i >= 0 && trimmed < trimTarget; i--) {
          const m = session.messages[i]
          if (m.role === "user" && typeof m.content === "string" && !m.content.startsWith("SYSTEM")) {
            session.messages.splice(i, 1)
            trimmed++
          }
        }
        session.messages.push({
          role: "user",
          content: "SYSTEM: " + trimmed + " old user messages were trimmed to stay within message limit.",
        })
      }
    }

    // Hard safety net: even if compaction/trimming can't bring the array back
    // under the cap (e.g. a tool-message-heavy tail), never let it grow unbounded.
    if (session.messages.length > MAX_MESSAGES + 5) {
      session.messages = session.messages.slice(-MAX_MESSAGES)
    }
    // The slice above can cut into the middle of a tool-call group, leaving a
    // leading tool message (or an assistant stripped of its results) that
    // providers reject — repair the ordering. Idempotent, so running it
    // unconditionally is safe.
    session.messages = repairToolCallOrdering(session.messages)

    // Compilation fix count — resets on manual user changes
    if (typeof body.message === "string" && body.message.startsWith("SYSTEM: COMPILATION DIAGNOSIS")) {
      session.compilationFixCount = (session.compilationFixCount ?? 0) + 1
      if ((session.compilationFixCount ?? 0) > MAX_COMPILATION_FIXES) {
        session.status = "waiting"
        session.updatedAt = Date.now()
        await saveSession(env.DB, userId, session, logger)
        if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
        return new Response(JSON.stringify({
          status: "fix_limit_reached",
          message: "Maximum auto-fix attempts reached. You can continue editing manually and re-run compilation.",
        }), {
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    } else if (!isContinuationRequest && !body.message?.startsWith("SYSTEM")) {
      // User made manual changes — reset the fix counter
      session.compilationFixCount = 0
    }

    // SYSTEM messages that aren't compilation diagnoses don't trigger agent processing
    if (!isContinuationRequest && typeof body.message === "string" && body.message.startsWith("SYSTEM") && !body.message.startsWith("SYSTEM: COMPILATION DIAGNOSIS")) {
      session.status = "waiting"
      session.updatedAt = Date.now()
      await saveSession(env.DB, userId, session, logger)
      if (sessionWriteClaimId) await releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId)
      return new Response(JSON.stringify({ status: "ok" }), {
        headers: { "Content-Type": "application/json", ...corsHeaders },
      })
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
        return new Response(JSON.stringify({ error: "CONTINUATION_UNAVAILABLE" }), {
          status: 409, headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      session.agentContinuationCount = 1
    }

    // Create SSE stream
    const { readable, writable } = new TransformStream()
    const writer = writable.getWriter()
    const encoder = new TextEncoder()
    let streamOpen = true
    let sendQueue = Promise.resolve()

    const send = async (data: unknown) => {
      const write = sendQueue.then(async () => {
        if (!streamOpen) return
        const enriched = typeof data === "object" && data !== null
          ? { ...(data as Record<string, unknown>), sessionId: session.id }
          : data
        const encoded = encoder.encode("data: " + JSON.stringify(enriched) + "\n\n")
        // Backpressure handling: if the internal buffer is full, wait for the consumer to drain
        try {
          if (writer.ready !== undefined) {
            const ready = await Promise.race([
              writer.ready,
              new Promise<null>(resolve => setTimeout(() => resolve(null), 5000)),
            ])
            if (ready === null) {
              // Timed out waiting for consumer — still write but log warning
              console.warn("SSE write backpressure timeout, forcing write")
            }
          }
          await writer.write(encoded)
        } catch (err) {
          // Stream may be closed, ignore write errors
          if (String(err).includes("closed") || String(err).includes("lock")) return
          throw err
        }
      })
      sendQueue = write.catch(() => {})
      return write
    }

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
      }).catch(async (err: Error) => {
        if (err.message === "AGENT_ABORTED") {
          logger.info("[AGENT ABORTED — client disconnected]")
          try { if (!writer.locked) await writer.close() } catch {}
          return
        }
        logger.error("Agent loop error", { error: err, userPlan, sessionId: session.id })
        try {
          let errMsg = err.message
          let retryAfter: number | null = null
          const errStatus = (err as { status?: number }).status
          const errName = (err as { name?: string }).name
          // Cloudflare edge errors (520-527) mean the provider's backend
          // timed out or went down mid-request — transient, retry shortly.
          const isCloudflareEdgeError = (errStatus !== undefined && errStatus >= 520 && errStatus <= 527)
            || /"code":52[0-7]/.test(err.message ?? "")
          if (err.message === "MODEL_RATE_LIMITED") {
            retryAfter = 30
          } else if (err.message === "MODEL_UNAVAILABLE") {
            errMsg = "MODEL_UNAVAILABLE"
            retryAfter = 15
          } else if (err.message === "MODEL_TIMEOUT" || errName === "AbortError" || errName === "TimeoutError" || errName === "APIConnectionTimeoutError" || err.message?.includes("timed out")) {
            errMsg = "MODEL_TIMEOUT"
            retryAfter = 30
          } else if (err.message?.includes("429") || err.message?.includes("rate limit")) {
            errMsg = "MODEL_RATE_LIMITED"
            retryAfter = 30
          } else if (err.message?.includes("503") || err.message?.includes("unavailable") || err.message?.includes("overloaded") || isCloudflareEdgeError) {
            errMsg = "MODEL_UNAVAILABLE"
            retryAfter = 15
          } else {
            retryAfter = null
          }
          await send({ type: "error", message: errMsg, retryAfter }).catch(() => { logger.warn("[agent] failed to send error to client") })
        } catch {}
        try { if (!writer.locked) await writer.close() } catch {}
      }).finally(() => {
        streamOpen = false
        clearInterval(heartbeatId)
        if (sessionWriteClaimId) {
          void releaseSessionWrite(env.DB, userId, session.id, sessionWriteClaimId).catch((releaseError) => {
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
