import { getContextSessionUser } from "../../../utils/auth"
import { getCorsHeaders } from "../../../utils/cors"
import { isRateLimited } from "../../../utils/rate-limit"
import { parseRouteParam, sessionIdSchema, turnIdSchema } from "../../../utils/request-schemas"
import { json, problem, rateLimited, unauthorized } from "../../../utils/response"
import type { SessionApiEnv } from "../../../types/environment"
import { getLogger, type ApiFunction } from "../../../types/context"
import { AGENT_PROTOCOL_VERSION } from "../../../../../src/types/agent-protocol"
import {
  acknowledgeAgentTurn,
  getSessionTurn,
  recoverStaleAgentTurn,
} from "../../../agent/turns"
import { getSessionVisibleMessagesV3 } from "../../../agent/messages"
import { loadStagedSnapshotForEnv } from "../../../agent/artifact-store"
import { getUncommittedSteers } from "../../../agent/steering"
import { friendlyAgentError } from "../../../../../src/lib/agent-errors"

type Env = SessionApiEnv

export const onRequestOptions: ApiFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

/**
 * Authoritative recovery endpoint for an agent turn.
 * Returns exact status, visible transcript messages, resume state, and snapshot metadata.
 */
export const onRequestGet: ApiFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const logger = getLogger(context)
  const sessionId = parseRouteParam(params, "id", sessionIdSchema)
  const turnId = parseRouteParam(params, "turnId", turnIdSchema)
  if (!sessionId || !turnId) return problem("Invalid turn identity", 400, "INVALID_TURN_ID", cors)

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const rate = await isRateLimited(env.DB, ip, 60, 60, "api")
  if (rate.limited) {
    return rateLimited(rate.retryAfter, cors)
  }

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return unauthorized(cors)
  const userId = sessionUser.user.id

  try {
    let turn = await getSessionTurn(env.DB, userId, sessionId, turnId)
    if (!turn) return problem("Turn not found", 404, "TURN_NOT_FOUND", cors)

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
    if (includeSnapshot) {
      stagedSnapshot = await loadStagedSnapshotForEnv(env, userId, sessionId, turnId)
    }

    const uncommittedSteers = await getUncommittedSteers(env.DB, userId, sessionId, turnId).catch(() => [])

    const resumeQuestionId = typeof turn.resumePayload?.questionId === "string"
      ? turn.resumePayload.questionId
      : undefined
    const resumeQuestion = typeof turn.resumePayload?.question === "string"
      ? turn.resumePayload.question
      : undefined
    const resumeOptions = Array.isArray(turn.resumePayload?.options)
      ? turn.resumePayload.options.filter((option): option is string => typeof option === "string")
      : []
    const resumeAttempt = typeof turn.resumePayload?.attempt === "number" && Number.isFinite(turn.resumePayload.attempt)
      ? turn.resumePayload.attempt
      : undefined

    return json({
      protocolVersion: AGENT_PROTOCOL_VERSION,
      sessionId,
      turnId,
      draftId: turn.draftId,
      status: turn.status,
      acknowledged: Boolean(turn.acknowledgedAt),
      lastEventId: turn.lastEventId,
      ...(turn.errorCode || turn.errorMessage
        ? {
            error: {
              code: turn.errorCode || "TURN_FAILED",
              message: friendlyAgentError(turn.errorCode || "TURN_FAILED"),
            },
          }
        : {}),
      ...(turn.resumeToken && turn.resumeKind
        ? {
            resumeState: {
              token: turn.resumeToken,
              kind: turn.resumeKind,
              ...(resumeQuestionId ? { questionId: resumeQuestionId } : {}),
              ...(resumeQuestion ? { question: resumeQuestion } : {}),
              ...(resumeOptions.length > 0 ? { options: resumeOptions } : {}),
              ...(resumeAttempt !== undefined ? { attempt: resumeAttempt } : {}),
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
    return problem("Unable to load turn state", 503, "TURN_STATE_UNAVAILABLE", cors)
  }
}

/**
 * Acknowledge that a completed turn's snapshot has been applied to the live draft.
 */
export const onRequestPost: ApiFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const sessionId = parseRouteParam(params, "id", sessionIdSchema)
  const turnId = parseRouteParam(params, "turnId", turnIdSchema)
  if (!sessionId || !turnId) return problem("Invalid turn identity", 400, "INVALID_TURN_ID", cors)

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const rate = await isRateLimited(env.DB, ip, 60, 60, "api")
  if (rate.limited) return rateLimited(rate.retryAfter, cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return unauthorized(cors)
  const userId = sessionUser.user.id

  const ackSuccess = await acknowledgeAgentTurn(env.DB, userId, sessionId, turnId)
  return json({ ok: true, acknowledged: ackSuccess }, 200, cors)
}
