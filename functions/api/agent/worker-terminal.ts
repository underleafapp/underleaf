import type { AgentSseWriter } from "./stream"
import { finishAgentTurn } from "./turns"
import { withdrawUnappliedSteers } from "./steering"

interface TurnIdentity {
  db: D1Database
  userId: string
  sessionId: string
  turnId: string
  leaseId: string
  writer: AgentSseWriter
}

export async function cancelAgentWorker(input: TurnIdentity): Promise<void> {
  await withdrawUnappliedSteers(input.db, input.userId, input.sessionId, input.turnId, "Turn was cancelled by user")
  const committed = await finishAgentTurn(input.db, {
    userId: input.userId,
    sessionId: input.sessionId,
    turnId: input.turnId,
    leaseId: input.leaseId,
    status: "cancelled",
    lastEventId: input.writer.lastEventId + 1,
  })
  if (committed) await input.writer.sendEvent("turn_cancelled", { message: "Agent turn cancelled by user." })
  await input.writer.close()
}

export async function failAgentWorker(
  input: TurnIdentity & { code: string; message: string; retryable: boolean },
): Promise<boolean> {
  const committed = await finishAgentTurn(input.db, {
    userId: input.userId,
    sessionId: input.sessionId,
    turnId: input.turnId,
    leaseId: input.leaseId,
    status: "failed",
    lastEventId: input.writer.lastEventId + 1,
    errorCode: input.code,
    errorMessage: input.message,
  })
  if (committed) {
    await input.writer.sendEvent("turn_failed", {
      code: input.code,
      message: input.message,
      retryable: input.retryable,
    })
  }
  await input.writer.close()
  return committed
}
