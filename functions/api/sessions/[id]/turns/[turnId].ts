import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders } from "../../../utils/cors"
import { isRateLimited } from "../../../utils/rate-limit"
import type { Logger } from "../../../utils/logger"
import { AGENT_PROTOCOL_VERSION } from "../../../../../src/types/agent-protocol"
import {
  acknowledgeAgentTurn,
  getSessionTurn,
  recoverStaleAgentTurn,
} from "../../../agent/turns"
import { getSessionVisibleMessagesV3 } from "../../../agent/messages"
import { loadStagedSnapshotFromR2 } from "../../../agent/run-agent"
import { getUncommittedSteers } from "../../../agent/steering"

interface Env {
  DB: D1Database
  DATA_BUCKET?: R2Bucket
}

function json(value: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  })
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

/**
 * Authoritative recovery endpoint for an agent turn.
 * Returns exact status, visible transcript messages, resume state, and snapshot metadata.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const logger = context.data.logger as Logger
  const sessionId = typeof params.id === "string" ? params.id : ""
  const turnId = typeof params.turnId === "string" ? params.turnId : ""
  if (!sessionId || !turnId) return json({ error: "Invalid turn identity", code: "INVALID_TURN_ID" }, 400, cors)

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const rate = await isRateLimited(env.DB, ip, 60, 60, "api")
  if (rate.limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter: rate.retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(rate.retryAfter ?? 60), ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }, 401, cors)
  const userId = sessionUser.user.id

  try {
    let turn = await getSessionTurn(env.DB, userId, sessionId, turnId)
    if (!turn) return json({ error: "Turn not found", code: "TURN_NOT_FOUND" }, 404, cors)

    if (turn.status === "running" && turn.leaseExpiresAt !== undefined && turn.leaseExpiresAt <= Date.now()) {
      await recoverStaleAgentTurn(env.DB, userId, sessionId, turnId).catch(() => false)
      turn = (await getSessionTurn(env.DB, userId, sessionId, turnId)) ?? turn
    }

    const messages = await getSessionVisibleMessagesV3(env.DB, userId, sessionId)

    const url = new URL(request.url)
    const includeSnapshot = url.searchParams.get("includeSnapshot") === "true"
      || turn.status === "completed"
      || turn.status === "waiting_compile"

    let stagedSnapshot = null
    if (includeSnapshot && env.DATA_BUCKET) {
      stagedSnapshot = await loadStagedSnapshotFromR2(env.DATA_BUCKET, userId, sessionId, turnId)
    }

    const uncommittedSteers = await getUncommittedSteers(env.DB, userId, sessionId, turnId).catch(() => [])

    return json({
      protocolVersion: AGENT_PROTOCOL_VERSION,
      sessionId,
      turnId,
      draftId: turn.draftId,
      status: turn.status,
      acknowledged: Boolean(turn.acknowledgedAt),
      lastEventId: turn.lastEventId,
      ...(turn.errorCode || turn.errorMessage
        ? { error: { code: turn.errorCode || "TURN_FAILED", message: turn.errorMessage || "" } }
        : {}),
      ...(turn.resumeToken && turn.resumeKind
        ? {
            resumeState: {
              token: turn.resumeToken,
              kind: turn.resumeKind,
              ...(turn.resumePayload?.questionId ? { questionId: String(turn.resumePayload.questionId) } : {}),
              ...(turn.resumePayload?.question ? { question: String(turn.resumePayload.question) } : {}),
              ...(Array.isArray(turn.resumePayload?.options) ? { options: turn.resumePayload.options as string[] } : {}),
              ...(typeof turn.resumePayload?.attempt === "number" ? { attempt: Number(turn.resumePayload.attempt) } : {}),
            },
          }
        : {}),
      snapshotMetadata: {
        baseDraftVersion: turn.baseDraftVersion,
        baseDraftDigest: turn.baseDraftDigest,
        ...(turn.checkpointVersion !== undefined ? { checkpointVersion: turn.checkpointVersion } : {}),
        ...(turn.checkpointDigest !== undefined ? { checkpointDigest: turn.checkpointDigest } : {}),
      },
      stagedSnapshot,
      messages,
      ...(uncommittedSteers.length > 0 ? { uncommittedSteers } : {}),
    }, 200, cors)
  } catch (error) {
    logger.error("Failed to load agent turn recovery state", { error: String(error), userId, sessionId, turnId })
    return json({ error: "Unable to load turn state", code: "TURN_STATE_UNAVAILABLE" }, 503, cors)
  }
}

/**
 * Acknowledge that a completed turn's snapshot has been applied to the live draft.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const sessionId = typeof params.id === "string" ? params.id : ""
  const turnId = typeof params.turnId === "string" ? params.turnId : ""
  if (!sessionId || !turnId) return json({ error: "Invalid turn identity", code: "INVALID_TURN_ID" }, 400, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }, 401, cors)
  const userId = sessionUser.user.id

  const ackSuccess = await acknowledgeAgentTurn(env.DB, userId, sessionId, turnId)
  return json({ ok: true, acknowledged: ackSuccess }, 200, cors)
}
