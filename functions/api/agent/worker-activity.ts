import { agentToolActivityMessage, normalizeAgentActivityMessage } from "../../../src/lib/agent-activity"
import { insertChatMessageV3 } from "./messages"
import type { AgentSseWriter } from "./stream"
import type { Logger } from "../utils/logger"

export { agentToolActivityMessage }

export function createActivityEmitter(input: {
  db: D1Database
  userId: string
  sessionId: string
  turnId: string
  writer: AgentSseWriter
  logger: Logger
}): (kind: string, message: string) => Promise<void> {
  return async (kind, message) => {
    const visibleMessage = normalizeAgentActivityMessage(message)
    let streamError: unknown
    try {
      await input.writer.sendEvent("activity", { kind, message: visibleMessage })
    } catch (error) {
      streamError = error
    }
    try {
      await insertChatMessageV3(input.db, {
        userId: input.userId,
        id: crypto.randomUUID(),
        sessionId: input.sessionId,
        turnId: input.turnId,
        role: "assistant",
        displayKind: "activity",
        content: visibleMessage,
      })
    } catch (error) {
      input.logger.warn("[agent worker] failed to persist activity marker", {
        turnId: input.turnId,
        error: error instanceof Error ? error.message : String(error),
      })
    }
    if (streamError) throw streamError
  }
}
