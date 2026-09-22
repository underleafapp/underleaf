import type {
  AgentAnswerRequest,
  AgentCompileResultRequest,
  AgentContinueRequest,
} from "../../../src/contracts/agent/protocol"
import { insertChatMessageV3 } from "./messages"
import { resolveAgentModel } from "./model"
import { finishAgentTurn, getSessionTurn, resumeAgentTurn as resumeDurableTurn } from "./turns"
import { launchAgentTurn } from "./turn-launch"
import {
  loadProviderContextForLaunch,
  releaseTurnBudget,
  reserveTurnBudget,
  type AgentRequestContext,
} from "./request-support"

type ResumeRequest = AgentAnswerRequest | AgentCompileResultRequest | AgentContinueRequest

function modelErrorResponse(error: "MODEL_UNAVAILABLE" | "PREMIUM_REQUIRED", corsHeaders: HeadersInit): Response {
  return new Response(JSON.stringify({ error }), {
    status: error === "PREMIUM_REQUIRED" ? 403 : 503,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  })
}

export async function resumeAgentTurn(
  context: AgentRequestContext,
  request: ResumeRequest,
): Promise<Response> {
  const { env, userId, userPlan, logger, corsHeaders } = context
  const { sessionId, turnId, draftId } = request
  const existingTurn = await getSessionTurn(env.DB, userId, sessionId, turnId)
  if (!existingTurn || (existingTurn.draftId && existingTurn.draftId !== draftId)) {
    return new Response(JSON.stringify({ error: "Turn not found", code: "TURN_NOT_FOUND" }), {
      status: 404,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  // The resume token proves that the caller may resume the turn, while the
  // question id binds an answer to the specific question shown in the UI.
  // Without this check any answer carrying a valid token could be persisted
  // against a different question and make a stale tab resume the wrong state.
  if (
    request.type === "answer"
    && typeof existingTurn.resumePayload?.questionId === "string"
    && existingTurn.resumePayload.questionId !== request.questionId
  ) {
    return new Response(JSON.stringify({
      error: "The answer does not match the pending question.",
      code: "RESUME_QUESTION_MISMATCH",
    }), {
      status: 409,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  const modelPreference = existingTurn.modelPreference ?? "auto"
  const reasoningEffort = existingTurn.reasoningEffort
  const resolved = resolveAgentModel(modelPreference, userPlan, env)
  if (!resolved.ok) return modelErrorResponse(resolved.error, corsHeaders)

  // Reserve before consuming the one-shot resume token so a budget failure
  // leaves the authoritative waiting state intact for a later retry.
  const { reservation, response } = await reserveTurnBudget(context)
  if (response || !reservation) {
    return response ?? new Response(JSON.stringify({ error: "Unable to reserve AI usage budget", code: "BUDGET_UNAVAILABLE" }), {
      status: 503,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  let resumed: Awaited<ReturnType<typeof resumeDurableTurn>>
  try {
    resumed = await resumeDurableTurn(env.DB, {
      userId,
      sessionId,
      turnId,
      resumeToken: request.resumeToken,
      resumeKind: request.type,
    })
  } catch (error) {
    await releaseTurnBudget(context, reservation)
    throw error
  }
  if (!resumed.ok) {
    await releaseTurnBudget(context, reservation)
    return new Response(JSON.stringify({
      error: "Unable to resume turn with provided resumeToken",
      code: resumed.reason === "token_mismatch" ? "RESUME_TOKEN_INVALID" : "INVALID_RESUME_STATE",
    }), {
      status: 409,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  if (request.type === "answer") {
    try {
      await insertChatMessageV3(env.DB, {
        userId,
        id: crypto.randomUUID(),
        sessionId,
        turnId,
        role: "user",
        displayKind: "text",
        content: request.answer,
      })
    } catch (error) {
      await finishAgentTurn(env.DB, {
        userId,
        sessionId,
        turnId,
        status: "failed",
        errorCode: "RESUME_MESSAGE_WRITE_FAILED",
        errorMessage: "Could not persist the answer used to resume this turn.",
      }).catch((finishError) => {
        logger.error("[agent endpoint] failed to compensate resume after answer write failure", { turnId, error: String(finishError) })
      })
      await releaseTurnBudget(context, reservation)
      throw error
    }
  }

  const providerContextRef = await loadProviderContextForLaunch(context, { sessionId, turnId }, reservation)
  const resumeInput = request.type === "answer"
    ? { type: "answer" as const, questionId: request.questionId, resumeToken: request.resumeToken, answer: request.answer }
    : request.type === "compile_result"
      ? { type: "compile_result" as const, resumeToken: request.resumeToken, ok: request.ok, diagnostics: request.diagnostics }
      : { type: "continue" as const, resumeToken: request.resumeToken }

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
    resumeInput,
    lastEventId: existingTurn.lastEventId,
    baseDraftVersion: existingTurn.baseDraftVersion,
    baseDraftDigest: existingTurn.baseDraftDigest,
    providerContextRef,
  }, corsHeaders)
}
