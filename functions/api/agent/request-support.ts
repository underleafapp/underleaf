import type { DocumentContent, Env, PublishingSettings, VariableDefinition } from "./types"
import { reserveBudget, releaseBudget, getBudgetRetryAfter, type BudgetReservation } from "../utils/budget"
import type { Logger } from "../utils/logger"
import { finishAgentTurn } from "./turns"
import { getSessionV3 } from "./session"
import { saveStagedSnapshot } from "./artifact-store"

const BUDGET_TOKENS = 50_000

export interface InitialSnapshot {
  title: string
  content: DocumentContent
  publishing: PublishingSettings
  variables: VariableDefinition[]
  cloudVersion: number
  digest: string
}

export interface RequestSupportContext {
  env: Env
  userId: string
  userPlan: string
  logger: Logger
  corsHeaders: HeadersInit
}

export interface AgentRequestContext extends RequestSupportContext {
  waitUntil: (promise: Promise<unknown>) => void
}

export type BudgetReservationResult = {
  reservation?: Awaited<ReturnType<typeof reserveBudget>>
  response?: Response
}

export async function reserveTurnBudget(context: RequestSupportContext): Promise<BudgetReservationResult> {
  let reservation: Awaited<ReturnType<typeof reserveBudget>>
  try {
    reservation = await reserveBudget(context.env, context.userPlan, context.userId, BUDGET_TOKENS)
  } catch {
    return {
      response: jsonError("AI usage budget exhausted", "BUDGET_EXHAUSTED", 402, context.corsHeaders),
    }
  }

  if (reservation.failure) {
    const premiumPaidFallback = context.userPlan === "premium"
      && reservation.failure === "total"
      && reservation.userReserved
    if (!premiumPaidFallback) {
      await releaseTurnBudget(context, reservation)
      const retryAfter = getBudgetRetryAfter(context.userPlan, reservation.failure === "user-weekly")
      return {
        response: jsonError("AI usage budget exhausted", "BUDGET_EXHAUSTED", 402, context.corsHeaders, {
          retryAfter,
          headers: { "Retry-After": String(retryAfter) },
        }),
      }
    }
  }

  return { reservation }
}

export async function releaseTurnBudget(
  context: RequestSupportContext,
  reservation: Awaited<ReturnType<typeof reserveBudget>>,
): Promise<void> {
  try {
    await releaseBudget(context.env, reservation, context.userPlan, context.userId)
  } catch (error) {
    context.logger.warn("[agent endpoint] failed to release unused AI budget", { error: String(error) })
  }
}

export async function loadProviderContextForLaunch(
  context: RequestSupportContext,
  identity: { sessionId: string; turnId: string },
  reservation: BudgetReservation,
): Promise<string | undefined> {
  try {
    return (await getSessionV3(context.env.DB, context.userId, identity.sessionId))?.providerContextRef
  } catch (error) {
    await finishAgentTurn(context.env.DB, {
      userId: context.userId,
      sessionId: identity.sessionId,
      turnId: identity.turnId,
      status: "failed",
      errorCode: "SESSION_LOAD_FAILED",
      errorMessage: "Could not load the conversation for this turn.",
    }).catch((finishError) => {
      context.logger.error("[agent endpoint] failed to compensate turn after session load error", {
        turnId: identity.turnId,
        error: String(finishError),
      })
    })
    await releaseTurnBudget(context, reservation)
    throw error
  }
}

export async function persistInitialSnapshot(
  context: RequestSupportContext,
  identity: { sessionId: string; turnId: string },
  reservation: BudgetReservation,
  snapshot: InitialSnapshot,
): Promise<Response | null> {
  try {
    await saveStagedSnapshot(context.env.DATA_BUCKET, context.userId, identity.sessionId, identity.turnId, snapshot)
    return null
  } catch (error) {
    context.logger.error("[agent endpoint] failed to persist initial turn snapshot", {
      turnId: identity.turnId,
      error: String(error),
    })
    await finishAgentTurn(context.env.DB, {
      userId: context.userId,
      sessionId: identity.sessionId,
      turnId: identity.turnId,
      status: "failed",
      errorCode: "STAGED_SNAPSHOT_WRITE_FAILED",
      errorMessage: "Could not persist the document checkpoint for this turn.",
    }).catch((finishError) => {
      context.logger.error("[agent endpoint] failed to mark snapshot write failure", {
        turnId: identity.turnId,
        error: String(finishError),
      })
    })
    await releaseTurnBudget(context, reservation)
    return jsonError("Document checkpoint storage is unavailable", "DOCUMENT_STORAGE_UNAVAILABLE", 503, context.corsHeaders)
  }
}

export function jsonError(
  error: string,
  code: string,
  status: number,
  corsHeaders: HeadersInit,
  options?: { retryAfter?: number; headers?: HeadersInit },
): Response {
  return new Response(JSON.stringify({ error, code, ...(options?.retryAfter === undefined ? {} : { retryAfter: options.retryAfter }) }), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
      ...corsHeaders,
    },
  })
}
