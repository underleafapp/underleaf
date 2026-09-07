import { getSessionUser } from "../../../../utils/auth"
import { getCorsHeaders } from "../../../../utils/cors"
import { isRateLimited } from "../../../../utils/rate-limit"
import { readJsonBody, MAX_AGENT_BODY } from "../../../../utils/limits"
import type { Logger } from "../../../../utils/logger"
import type { Env } from "../../../types"
import { createTurnSteer, getUncommittedSteers } from "../../../steering"
import { steerTurnRequestSchema } from "../../../../../../src/types/agent-protocol"

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const logger = context.data.logger as Logger
  const sessionId = typeof params.sessionId === "string" ? params.sessionId : ""
  const turnId = typeof params.turnId === "string" ? params.turnId : ""
  if (!sessionId || !turnId) {
    return new Response(JSON.stringify({ error: "Invalid turn identity", code: "INVALID_TURN_ID" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const rate = await isRateLimited(env.DB, ip, 60, 60, "agent")
  if (rate.limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter: rate.retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(rate.retryAfter ?? 60), ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  const userId = sessionUser.user.id

  try {
    const parsedBody = await readJsonBody<Record<string, unknown>>(request, MAX_AGENT_BODY)
    if (!parsedBody.ok) return parsedBody.response

    const parsed = steerTurnRequestSchema.safeParse(parsedBody.body)
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: "Invalid steering request payload", details: parsed.error.issues }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const steeringText = (parsed.data.input ?? parsed.data.message ?? "").trim()
    const result = await createTurnSteer(env.DB, {
      userId,
      sessionId,
      targetTurnId: turnId,
      clientMessageId: parsed.data.clientMessageId,
      input: steeringText,
      message: steeringText,
      attachments: parsed.data.attachments,
    })

    if (!result.ok) {
      if (result.reason === "turn_not_found") {
        return new Response(JSON.stringify({ error: "Turn not found", code: "TURN_NOT_FOUND" }), {
          status: 404,
          headers: { "Content-Type": "application/json", ...cors },
        })
      }
      // Turn is already terminal: reject with input intact so client can offer Queue instead
      return new Response(JSON.stringify({
        error: "Active turn has already concluded.",
        code: "TURN_ALREADY_TERMINAL",
        steer: {
          clientMessageId: parsed.data.clientMessageId,
          input: steeringText,
          message: steeringText,
          attachments: parsed.data.attachments,
        },
      }), {
        status: 409,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    return new Response(JSON.stringify({ ok: true, steer: result.steer }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (error) {
    logger.error("Failed to accept turn steer", { error, userId, sessionId, turnId })
    return new Response(JSON.stringify({ error: "Unable to accept steering input", code: "STEER_UNAVAILABLE" }), {
      status: 503,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const logger = context.data.logger as Logger
  const sessionId = typeof params.sessionId === "string" ? params.sessionId : ""
  const turnId = typeof params.turnId === "string" ? params.turnId : ""
  if (!sessionId || !turnId) {
    return new Response(JSON.stringify({ error: "Invalid turn identity", code: "INVALID_TURN_ID" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  const userId = sessionUser.user.id

  try {
    const steers = await getUncommittedSteers(env.DB, userId, sessionId, turnId)
    return new Response(JSON.stringify({ ok: true, steers }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (error) {
    logger.error("Failed to retrieve uncommitted steers", { error, userId, sessionId, turnId })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}
