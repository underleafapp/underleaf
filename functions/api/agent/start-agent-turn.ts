import type {
  AgentStartQueuedRequest,
  AgentStartRequest,
} from "../../../src/contracts/agent/protocol"
import type { DocumentContent, PublishingSettings, VariableDefinition } from "./types"
import { generateConversationTitle } from "./messages"
import { resolveAgentModel } from "./model"
import { claimAndPromoteQueuedSubmission } from "./queue"
import { restorePromotedQueuedSubmission } from "./queue-recovery"
import {
  getAgentTurn,
  finishAgentTurn,
  startAgentTurn as createAgentTurn,
} from "./turns"
import { launchAgentTurn } from "./turn-launch"
import {
  loadProviderContextForLaunch,
  persistInitialSnapshot,
  releaseTurnBudget,
  reserveTurnBudget,
  jsonError,
  type AgentRequestContext,
} from "./request-support"
import { AGENT_PROTOCOL_VERSION, computeAgentInputHash } from "../../../src/contracts/agent/protocol"

function snapshotFromRequest(request: AgentStartRequest | AgentStartQueuedRequest) {
  return {
    title: request.document.title ?? "Untitled document",
    content: request.document.content as DocumentContent,
    publishing: request.document.publishing as PublishingSettings,
    variables: request.document.variables as VariableDefinition[],
    cloudVersion: request.savedDraftVersion,
    digest: request.baseDigest,
  }
}

function modelErrorResponse(error: "MODEL_UNAVAILABLE" | "PREMIUM_REQUIRED", corsHeaders: HeadersInit): Response {
  return new Response(JSON.stringify({ error }), {
    status: error === "PREMIUM_REQUIRED" ? 403 : 503,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  })
}

function turnStateResponse(turn: Awaited<ReturnType<typeof getAgentTurn>>, corsHeaders: HeadersInit): Response {
  if (!turn) return jsonError("Turn not found", "TURN_NOT_FOUND", 404, corsHeaders)
  return new Response(JSON.stringify({
    protocolVersion: AGENT_PROTOCOL_VERSION,
    sessionId: turn.sessionId,
    turnId: turn.turnId,
    draftId: turn.draftId,
    status: turn.status,
    acknowledged: Boolean(turn.acknowledgedAt),
    created: false,
    turn,
  }), {
    status: 200,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  })
}

async function restoreQueuedStartupSubmission(
  context: AgentRequestContext,
  identity: { sessionId: string; turnId: string; submissionId: string },
): Promise<void> {
  try {
    const restored = await restorePromotedQueuedSubmission(
      context.env.DB,
      context.userId,
      identity.sessionId,
      identity.submissionId,
      identity.turnId,
    )
    if (!restored) {
      context.logger.warn("[agent endpoint] queued submission was no longer promoted during startup compensation", {
        turnId: identity.turnId,
        submissionId: identity.submissionId,
      })
    }
  } catch (error) {
    context.logger.error("[agent endpoint] failed to restore queued submission after startup failure", {
      turnId: identity.turnId,
      submissionId: identity.submissionId,
      error: String(error),
    })
  }
}

async function finishAndRestoreQueuedStartup(
  context: AgentRequestContext,
  identity: { sessionId: string; turnId: string; submissionId: string },
  failure: { errorCode: string; errorMessage: string },
): Promise<void> {
  try {
    await finishAgentTurn(context.env.DB, {
      userId: context.userId,
      sessionId: identity.sessionId,
      turnId: identity.turnId,
      status: "failed",
      errorCode: failure.errorCode,
      errorMessage: failure.errorMessage,
    })
  } catch (error) {
    context.logger.error("[agent endpoint] failed to compensate queued turn after startup failure", {
      turnId: identity.turnId,
      error: String(error),
    })
  }
  await restoreQueuedStartupSubmission(context, identity)
}

export async function startQueuedAgentTurn(
  context: AgentRequestContext,
  request: AgentStartQueuedRequest,
): Promise<Response> {
  const { env, userId, userPlan, logger, corsHeaders } = context
  const promoted = await claimAndPromoteQueuedSubmission(env.DB, {
    userId,
    sessionId: request.sessionId,
    submissionId: request.submissionId,
    draftId: request.draftId,
    savedDraftVersion: request.savedDraftVersion,
    baseDigest: request.baseDigest,
  })
  if (!promoted.ok) {
    if (promoted.reason === "no_pending_submission") return jsonError("No queued submission found", "QUEUE_EMPTY", 404, corsHeaders)
    if (promoted.reason === "session_draft_mismatch") return jsonError("This session is already bound to a different draft.", "SESSION_DRAFT_MISMATCH", 400, corsHeaders)
    return new Response(JSON.stringify({ error: "Another agent turn is already active on this session.", code: "SESSION_BUSY" }), {
      status: 409,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  const { turn, submission } = promoted
  const sessionId = turn.sessionId
  const turnId = turn.turnId
  const draftId = turn.draftId
  const modelPreference = submission.modelPreference ?? "auto"
  const reasoningEffort = submission.reasoningEffort
  const resolved = resolveAgentModel(modelPreference, userPlan, env)
  if (!resolved.ok) {
    await finishAndRestoreQueuedStartup(context, {
      sessionId,
      turnId,
      submissionId: submission.id,
    }, {
      errorCode: resolved.error,
      errorMessage: "Model resolution failed",
    })
    return modelErrorResponse(resolved.error, corsHeaders)
  }

  const { reservation, response } = await reserveTurnBudget(context)
  if (response || !reservation) {
    await finishAndRestoreQueuedStartup(context, {
      sessionId,
      turnId,
      submissionId: submission.id,
    }, {
      errorCode: "BUDGET_UNAVAILABLE",
      errorMessage: "Unable to reserve AI usage budget",
    })
    return response ?? jsonError("Unable to reserve AI usage budget", "BUDGET_UNAVAILABLE", 503, corsHeaders)
  }

  const snapshotError = await persistInitialSnapshot(context, { sessionId, turnId }, reservation, snapshotFromRequest(request))
  if (snapshotError) {
    await restoreQueuedStartupSubmission(context, { sessionId, turnId, submissionId: submission.id })
    return snapshotError
  }
  let providerContextRef: string | undefined
  try {
    providerContextRef = await loadProviderContextForLaunch(context, { sessionId, turnId }, reservation)
  } catch (error) {
    await restoreQueuedStartupSubmission(context, { sessionId, turnId, submissionId: submission.id })
    throw error
  }
  return launchAgentTurn({
    env,
    waitUntil: context.waitUntil,
    userId,
    userPlan,
    sessionId,
    turnId,
    draftId,
    modelPreference,
    reasoningEffort,
    logger,
    budgetReservation: reservation,
    initialSnapshot: request.document,
    baseDraftVersion: request.savedDraftVersion,
    baseDraftDigest: request.baseDigest,
    userPrompt: submission.message,
    attachments: submission.attachments,
    providerContextRef,
  }, corsHeaders)
}

export async function startAgentTurn(
  context: AgentRequestContext,
  request: AgentStartRequest,
): Promise<Response> {
  const { env, userId, userPlan, logger, corsHeaders } = context
  const modelPreference = request.modelPreference ?? "auto"
  const reasoningEffort = request.reasoningEffort
  const resolved = resolveAgentModel(modelPreference, userPlan, env)
  if (!resolved.ok) return modelErrorResponse(resolved.error, corsHeaders)

  const inputHash = await computeAgentInputHash({
    draftId: request.draftId,
    message: request.message,
    attachments: request.attachments,
    baseDigest: request.baseDigest,
    savedDraftVersion: request.savedDraftVersion,
    modelPreference: request.modelPreference,
    reasoningEffort: request.reasoningEffort,
  })
  const existing = await getAgentTurn(env.DB, userId, request.turnId)
  if (existing) {
    if (existing.inputHash !== inputHash || existing.sessionId !== request.sessionId || existing.draftId !== request.draftId) {
      return jsonError("A turn with this turnId already exists with a different request payload.", "IDEMPOTENCY_MISMATCH", 409, corsHeaders)
    }
    return turnStateResponse(existing, corsHeaders)
  }

  const { reservation, response } = await reserveTurnBudget(context)
  if (response || !reservation) return response ?? jsonError("Unable to reserve AI usage budget", "BUDGET_UNAVAILABLE", 503, corsHeaders)

  let started: Awaited<ReturnType<typeof createAgentTurn>>
  try {
    started = await createAgentTurn(env.DB, {
      userId,
      turnId: request.turnId,
      sessionId: request.sessionId,
      draftId: request.draftId,
      inputHash,
      baseDraftVersion: request.savedDraftVersion,
      baseDraftDigest: request.baseDigest,
      conversationTitle: generateConversationTitle(request.message),
      modelPreference: request.modelPreference,
      reasoningEffort: request.reasoningEffort,
      userPrompt: request.message,
      attachments: JSON.stringify(request.attachments),
      initialUserMessage: { id: crypto.randomUUID(), content: request.message },
    })
  } catch (error) {
    await releaseTurnBudget(context, reservation)
    throw error
  }

  if (!started.ok) {
    await releaseTurnBudget(context, reservation)
    if (started.reason === "idempotency_mismatch") return jsonError("A turn with this turnId already exists with a different request payload.", "IDEMPOTENCY_MISMATCH", 409, corsHeaders)
    if (started.reason === "session_draft_mismatch") return jsonError("This session is already bound to a different draft.", "SESSION_DRAFT_MISMATCH", 400, corsHeaders)
    return new Response(JSON.stringify({ error: "Another agent turn is already active on this session.", code: "SESSION_BUSY", activeTurn: started.turn }), {
      status: 409,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }
  if (!started.created) {
    await releaseTurnBudget(context, reservation)
    return turnStateResponse(started.turn, corsHeaders)
  }

  const snapshotError = await persistInitialSnapshot(context, { sessionId: request.sessionId, turnId: request.turnId }, reservation, snapshotFromRequest(request))
  if (snapshotError) return snapshotError
  const providerContextRef = await loadProviderContextForLaunch(context, { sessionId: request.sessionId, turnId: request.turnId }, reservation)
  return launchAgentTurn({
    env,
    waitUntil: context.waitUntil,
    userId,
    userPlan,
    sessionId: request.sessionId,
    turnId: request.turnId,
    draftId: request.draftId,
    modelPreference,
    reasoningEffort,
    logger,
    budgetReservation: reservation,
    initialSnapshot: request.document,
    baseDraftVersion: request.savedDraftVersion,
    baseDraftDigest: request.baseDigest,
    userPrompt: request.message,
    attachments: request.attachments,
    providerContextRef,
  }, corsHeaders)
}
