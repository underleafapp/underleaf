import type { CanonicalAttachment, DocumentSnapshotV2 } from "../../../src/contracts/agent/protocol"
import type { BudgetReservation } from "../utils/budget"
import type { Logger } from "../utils/logger"
import type { Env } from "./types"
import { runAgentTurnWorker, type RunAgentWorkerParams } from "./run-agent"
import type { AgentResumeInput } from "./tools"
import type { AgentSseWriter } from "./stream"
import { createAgentSseWriter } from "./stream"

export interface TurnLaunchContext {
  env: Env
  waitUntil: (promise: Promise<unknown>) => void
  userId: string
  userPlan: string
  sessionId: string
  turnId: string
  draftId: string
  modelPreference: string
  reasoningEffort?: string
  logger: Logger
  budgetReservation: BudgetReservation
  baseDraftVersion: number
  baseDraftDigest: string
  initialSnapshot?: DocumentSnapshotV2
  userPrompt?: string
  attachments?: CanonicalAttachment[]
  resumeInput?: AgentResumeInput
  lastEventId?: number
  providerContextRef?: string
}

/** Build the single SSE response used by every agent turn entry point. */
export function createTurnStreamResponse(readable: ReadableStream<Uint8Array>, corsHeaders: HeadersInit): Response {
  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
      ...corsHeaders,
    },
  })
}

/**
 * Launch the durable worker and return its stream. The worker is deliberately
 * passed a complete immutable launch object so start, queue promotion, and
 * resume cannot drift in their worker wiring.
 */
export function launchAgentTurn(
  context: TurnLaunchContext,
  corsHeaders: HeadersInit,
): Response {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const writer: AgentSseWriter = createAgentSseWriter(
    writable.getWriter(),
    { sessionId: context.sessionId, turnId: context.turnId },
    context.lastEventId ?? 0,
  )

  const workerParams: RunAgentWorkerParams = {
    env: context.env,
    userId: context.userId,
    userPlan: context.userPlan,
    sessionId: context.sessionId,
    turnId: context.turnId,
    draftId: context.draftId,
    modelPreference: context.modelPreference,
    reasoningEffort: context.reasoningEffort,
    writer,
    logger: context.logger,
    budgetReservation: context.budgetReservation,
    initialSnapshot: context.initialSnapshot,
    baseDraftVersion: context.baseDraftVersion,
    baseDraftDigest: context.baseDraftDigest,
    userPrompt: context.userPrompt,
    attachments: context.attachments,
    providerContextRef: context.providerContextRef,
    resumeInput: context.resumeInput,
  }

  context.waitUntil(runAgentTurnWorker(workerParams))
  return createTurnStreamResponse(readable, corsHeaders)
}
