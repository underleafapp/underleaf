import type { Env, Session } from "./types"
import { OPENAI_MODELS_LIST, GEMINI_MODELS_LIST, DEEPSEEK_MODELS_LIST } from "./types"
import type { Logger } from "../utils/logger"
import { getCorsHeaders } from "../utils/cors"
import { getSessionUser } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { getBudgetRetryAfter, releaseBudget, reserveBudget } from "../utils/budget"
import { extractCleanTitle, compactPastSetBlocks } from "./messages"
import { runAgentLoop } from "./run-agent"
import { readJsonBody, MAX_AGENT_BODY } from "../utils/limits"
import { loadSession, createSession, saveSession } from "./session"
import { MAX_MESSAGES } from "./constants"

const corsHeaders = getCorsHeaders()

const MAX_MESSAGE_LENGTH = 100000
const MAX_BLOCKS = 500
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
    message: string
    blocks?: unknown[]
    title?: string
    pdfOptions?: Record<string, unknown>
    blockDefaults?: Record<string, Record<string, unknown>>
    modelPreference?: string
    reasoningEffort?: string
  }
  const parsed = await readJsonBody<typeof body>(request, MAX_AGENT_BODY)
  if (!parsed.ok) return parsed.response
  body = parsed.body

  let budgetReservation: Awaited<ReturnType<typeof reserveBudget>> | undefined
  let skipTotalSettlement = false

  const geminiApiKeys = typeof env.GEMINI_API_KEYS === "string"
    ? env.GEMINI_API_KEYS.split(",").map(k => k.trim()).filter(Boolean)
    : env.GEMINI_API_KEY ? [env.GEMINI_API_KEY] : []
  const openAiApiKeys = typeof env.OPENAI_API_KEYS === "string"
    ? env.OPENAI_API_KEYS.split(",").map(k => k.trim()).filter(Boolean)
    : env.OPENAI_API_KEY ? [env.OPENAI_API_KEY] : []
  const deepSeekApiKeys = typeof env.DEEPSEEK_API_KEYS === "string"
    ? env.DEEPSEEK_API_KEYS.split(",").map(k => k.trim()).filter(Boolean)
    : env.DEEPSEEK_API_KEY ? [env.DEEPSEEK_API_KEY] : []

  const modelPreference = body.modelPreference ?? "auto"
  const reasoningEffort = body.reasoningEffort

  if (modelPreference === "auto") {
    // DeepSeek is premium-only, so a free-plan user needs a usable OpenAI or
    // Gemini key. Premium users may run on any configured provider.
    const hasUsableKey = userPlan === "premium"
      ? openAiApiKeys.length > 0 || geminiApiKeys.length > 0 || deepSeekApiKeys.length > 0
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
    if (isOpenAIModel) {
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
      if (userPlan !== "premium") {
        return new Response(JSON.stringify({ error: "PREMIUM_REQUIRED" }), {
          status: 403,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
      if (!deepSeekApiKeys.length) {
        return new Response(JSON.stringify({ error: "MODEL_UNAVAILABLE" }), {
          status: 503,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    }
  }

  try {
    logger.info("[REQUEST]", {
      geminiKeyCount: geminiApiKeys.length,
      openAiKeyCount: openAiApiKeys.length,
      deepSeekKeyCount: deepSeekApiKeys.length,
      userPlan, userId,
      hasBlocks: !!body.blocks?.length,
      blockCount: body.blocks?.length ?? 0,
      messagePreview: body.message?.slice(0, 200),
    })

    if (!body.message?.trim()) {
      return new Response(JSON.stringify({ error: "message is required" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    // Strip base64 images from the message — OCR text + description are sufficient
    let rawMessage = body.message
    if (typeof rawMessage === "string") {
      // Strip inline base64 images
      const base64Stripped = rawMessage.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image description/OCR provided in block data]")
      // Strip long base64-like strings that aren't caught by the above (e.g. from attachments)
      const cleaned = base64Stripped.replace(/[a-zA-Z0-9+/=]{200,}/g, (match) => {
        if (/^[a-zA-Z0-9+/=]+$/.test(match) && match.length % 4 === 0) {
          return "[base64 data stripped]"
        }
        return match
      })
      body.message = cleaned
    }

    if (body.message.length > MAX_MESSAGE_LENGTH) {
      return new Response(JSON.stringify({ error: "Message exceeds " + MAX_MESSAGE_LENGTH.toLocaleString() + " character limit" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    const MAX_ATTACHMENT_TEXT = 20000
    if (body.message.length > MAX_ATTACHMENT_TEXT) {
      body.message = body.message.slice(0, MAX_ATTACHMENT_TEXT) + "\n\n[... remaining attachment text truncated to " + MAX_ATTACHMENT_TEXT.toLocaleString() + " characters ...]"
    }

    if (body.blocks && body.blocks.length > MAX_BLOCKS) {
      return new Response(JSON.stringify({ error: "Blocks array exceeds " + MAX_BLOCKS + " item limit" }), {
        status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
      })
    }

    let session: Session
    if (body.sessionId) {
      const loaded = await loadSession(env.DB, userId, body.sessionId, body, extractCleanTitle)
      if (loaded) {
        session = loaded
        logger.info("[SESSION RESTORED]", {
          sessionId: body.sessionId,
          existingBlocks: (session.blocks ?? []).length,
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

    // Process user message
    let userMsgContent = body.message
    if (typeof userMsgContent === "string" && userMsgContent.includes("data:image/")) {
      userMsgContent = userMsgContent.replace(/data:image\/[a-zA-Z0-9+\/]+;base64,[a-zA-Z0-9+\/=]+/g, "[image base64 hidden]")
    }

    // Inject askUser answers — match by questionId for precision
    if (body.sessionId) {
      // Find the last unanswered askUser by scanning for the newest assistant message
      // with an askUser tool-call that has no matching answered tool-result
      let targetQuestionId: string | undefined
      let targetToolCallId: string | undefined
      let targetArgs: Record<string, unknown> | undefined

      for (let i = session.messages.length - 1; i >= 0; i--) {
        const msg = session.messages[i]
        if (msg?.role === "assistant" && Array.isArray(msg.content)) {
          for (const part of msg.content) {
            if (part && typeof part === "object" && part.type === "tool-call" && part.toolName === "askUser") {
              const args = (part.input ?? part.args ?? {}) as Record<string, unknown>
              const qId = args.questionId as string | undefined
              const tcId = part.toolCallId as string | undefined

              if (!tcId) continue

              // Check if already answered
              const alreadyAnswered = session.messages.some((m: any) =>
                m?.role === "tool" && Array.isArray(m.content) &&
                m.content.some((p: any) =>
                  p?.type === "tool-result" &&
                  (qId ? p.output?.value?.questionId === qId : p.toolCallId === tcId) &&
                  p.output?.value?.status === "answered"
                )
              )
              if (!alreadyAnswered) {
                targetQuestionId = qId
                targetToolCallId = tcId
                targetArgs = args
                break
              }
            }
          }
          if (targetToolCallId) break
        }
      }

      if (targetArgs && targetToolCallId) {
        // Filter out any previous unmatched tool results for this question
        session.messages = session.messages.map((m: any) => {
          if (m.role !== "tool" || !Array.isArray(m.content)) return m
          const filtered = m.content.filter((p: any) => {
            if (p?.type !== "tool-result" || p.toolName !== "askUser") return true
            if (targetQuestionId && p.output?.value?.questionId === targetQuestionId) return false
            if (p.toolCallId === targetToolCallId) return false
            return true
          })
          if (filtered.length === 0) return null
          return filtered.length === m.content.length ? m : { ...m, content: filtered }
        }).filter(Boolean)

        session.messages.push({
          role: "tool",
          content: [{
            type: "tool-result",
            toolCallId: targetToolCallId,
            toolName: "askUser",
            output: {
              type: "json",
              value: {
                status: "answered",
                question: (targetArgs.question as string) || "",
                answer: userMsgContent,
                ...(targetQuestionId ? { questionId: targetQuestionId } : {}),
              },
            },
          }],
        })
      }
    }

    session.messages.push({ role: "user", content: userMsgContent })
    session.status = "active"

    // Trim messages — use compaction to preserve meaning instead of blind splice
    if (session.messages.length > MAX_MESSAGES) {
      const compacted = compactPastSetBlocks(session.messages, session.blocks)
      if (compacted.length < session.messages.length) {
        session.messages = compacted
        session.messages.push({
          role: "user",
          content: "SYSTEM: Messages were compacted to stay within the " + MAX_MESSAGES + "-message limit.",
        })
      }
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

    // Compilation fix count — resets on manual user changes
    if (typeof body.message === "string" && body.message.startsWith("SYSTEM: COMPILATION DIAGNOSIS")) {
      session.compilationFixCount = (session.compilationFixCount ?? 0) + 1
      if ((session.compilationFixCount ?? 0) > MAX_COMPILATION_FIXES) {
        session.status = "waiting"
        session.updatedAt = Date.now()
        await saveSession(env.DB, userId, session, logger)
        return new Response(JSON.stringify({
          status: "fix_limit_reached",
          message: "Maximum auto-fix attempts reached. You can continue editing manually and re-run compilation.",
        }), {
          headers: { "Content-Type": "application/json", ...corsHeaders },
        })
      }
    } else if (!body.message?.startsWith("SYSTEM")) {
      // User made manual changes — reset the fix counter
      session.compilationFixCount = 0
    }

    // SYSTEM messages that aren't compilation diagnoses don't trigger agent processing
    if (typeof body.message === "string" && body.message.startsWith("SYSTEM") && !body.message.startsWith("SYSTEM: COMPILATION DIAGNOSIS")) {
      session.status = "waiting"
      session.updatedAt = Date.now()
      await saveSession(env.DB, userId, session, logger)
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

    // Create SSE stream
    const { readable, writable } = new TransformStream()
    const writer = writable.getWriter()
    const encoder = new TextEncoder()

    const send = async (data: unknown) => {
      const enriched = typeof data === "object" && data !== null
        ? { ...(data as Record<string, unknown>), sessionId: session.id }
        : data
      const encoded = encoder.encode("data: " + JSON.stringify(enriched) + "\n\n")
      // Backpressure handling: if the internal buffer is full, wait for the consumer to drain
      try {
        const backpressureLimit = 64 * 1024 // 64KB buffer threshold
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
    }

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
        logger.error("Agent loop error", { error: err.stack || err.message || String(err) })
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
    logger.error("Agent API error", { error: err instanceof Error ? err.message : String(err) })
    if (budgetReservation) {
      await releaseBudget(env, budgetReservation, userPlan, userId).catch(() => {
        logger.warn("[agent] failed to release budget after request setup error")
      })
    }
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400, headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }
}
