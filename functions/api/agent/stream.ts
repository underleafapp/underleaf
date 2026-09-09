import {
  createAgentEvent,
  parseAgentEvent,
  type AgentEvent,
} from "../../../src/types/agent-protocol"

export interface AgentSseContext {
  sessionId: string
  turnId: string
}

export interface AgentSseWriter {
  send(event: AgentEvent): Promise<void>
  sendEvent<T extends AgentEvent["type"]>(
    type: T,
    payload: Omit<Extract<AgentEvent, { type: T }>, "protocolVersion" | "sessionId" | "turnId" | "eventId" | "type">,
  ): Promise<void>
  close(): Promise<void>
  readonly terminalSent: boolean
  readonly open: boolean
  readonly lastEventId: number
}

const TERMINAL_EVENT_TYPES = new Set<AgentEvent["type"]>([
  "turn_finished",
  "turn_failed",
  "turn_cancelled",
])

export function createAgentSseWriter(
  writer: WritableStreamDefaultWriter<Uint8Array>,
  context: AgentSseContext,
  initialSeq = 0,
): AgentSseWriter {
  let eventSeq = Math.max(0, initialSeq)
  let terminalSent = false
  let isOpen = true
  const encoder = new TextEncoder()

  const safeWrite = async (data: string): Promise<boolean> => {
    if (!isOpen) return false
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        writer.write(encoder.encode(data)),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("SSE client stopped reading")), 10_000) }),
      ])
      return true
    } catch {
      isOpen = false
      if (typeof writer.abort === "function") void writer.abort().catch(() => undefined)
      return false
    } finally {
      clearTimeout(timeout)
    }
  }

  return {
    get terminalSent() {
      return terminalSent
    },
    get open() {
      return isOpen
    },
    get lastEventId() {
      return eventSeq
    },

    async send(event: AgentEvent): Promise<void> {
      if (terminalSent) {
        return
      }
      if (TERMINAL_EVENT_TYPES.has(event.type)) {
        terminalSent = true
      }
      const sseString = `id: ${event.eventId}\ndata: ${JSON.stringify(event)}\n\n`
      await safeWrite(sseString)
    },

    async sendEvent<T extends AgentEvent["type"]>(
      type: T,
      payload: Omit<Extract<AgentEvent, { type: T }>, "protocolVersion" | "sessionId" | "turnId" | "eventId" | "type">,
    ): Promise<void> {
      if (terminalSent) return
      eventSeq++
      const event = createAgentEvent(context.sessionId, context.turnId, eventSeq, type, payload)
      // Assert shape validity
      parseAgentEvent(event)
      await this.send(event)
    },

    async close(): Promise<void> {
      if (!isOpen) return
      isOpen = false
      try {
        await writer.close()
      } catch {}
    },
  }
}
