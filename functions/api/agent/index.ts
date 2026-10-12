import type { Env } from "./types"
import { getLogger } from "../types/context"
import { getCorsHeaders } from "../utils/cors"
import { getContextSessionUser } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { readJsonBody, MAX_AGENT_BODY } from "../utils/limits"
import { isSupportedAttachmentContentType } from "./media"
import {
  AGENT_PROTOCOL_VERSION,
  safeParseAgentRequest,
  type AgentRequest,
} from "../../../src/types/agent-protocol"
import { startAgentTurn, startQueuedAgentTurn } from "./start-agent-turn"
import { resumeAgentTurn } from "./resume-agent-turn"

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context
  const logger = getLogger(context)
  // Resolve CORS from the actual request. A module-level header snapshot is
  // shared across requests and silently drops credentials for allowed origins.
  const corsHeaders = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const rateLimit = await isRateLimited(env.DB, ip, 60, 60, "agent")
  if (rateLimit.limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter: rateLimit.retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(rateLimit.retryAfter ?? 60), ...corsHeaders },
    })
  }

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser?.user?.id) {
    return new Response(JSON.stringify({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  const rawJson = await readJsonBody<Record<string, unknown>>(request, MAX_AGENT_BODY, corsHeaders)
  if (!rawJson.ok) {
    // Preserve the parser's distinction between malformed JSON (400) and an
    // oversized body (413), including the CORS headers for browser clients.
    return rawJson.response
  }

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
  if (!env.DATA_BUCKET) {
    return new Response(JSON.stringify({ error: "Document checkpoint storage is unavailable", code: "DOCUMENT_STORAGE_UNAVAILABLE" }), {
      status: 503,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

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

  const requestContext = {
    env,
    userId: sessionUser.user.id,
    userPlan: sessionUser.user.plan || "free",
    logger,
    corsHeaders,
    waitUntil: (promise: Promise<unknown>) => context.waitUntil(promise),
  }

  if (req.type === "start_queued") return startQueuedAgentTurn(requestContext, req)
  if (req.type === "start") return startAgentTurn(requestContext, req)
  return resumeAgentTurn(requestContext, req)
}
