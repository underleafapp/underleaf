import {
  createAgentEvent,
  parseAgentEvent,
  type AgentEvent,
} from "../../../src/contracts/agent/protocol"

export interface AgentSseContext {
  sessionId: string
  turnId: string
}

export interface AgentEventStream {
  /** Emit an already validated event through the SSE framing boundary. */
  emit(event: AgentEvent): Promise<void>
  /** Emit a protocol heartbeat while keeping the stream alive. */
  heartbeat(): Promise<void>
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

/** Compatibility name retained for existing API and worker call sites. */
export type AgentSseWriter = AgentEventStream

const TERMINAL_EVENT_TYPES = new Set<AgentEvent["type"]>([
  "turn_finished",
  "turn_failed",
  "turn_cancelled",
])

export interface AgentEventStreamOptions {
  initialEventId?: number
  backpressureTimeoutMs?: number
}

/**
 * Validated, close-once SSE transport. Provider/worker code only sees this
 * port; framing and writer backpressure remain inside the adapter.
 */
export function createAgentEventStream(
  writer: WritableStreamDefaultWriter<Uint8Array>,
  context: AgentSseContext,
  options: AgentEventStreamOptions | number = {},
): AgentEventStream {
  const initialEventId = typeof options === "number" ? options : options.initialEventId ?? 0
  const backpressureTimeoutMs = typeof options === "number" ? 10_000 : options.backpressureTimeoutMs ?? 10_000
  let eventSeq = Math.max(0, initialEventId)
  let terminalSent = false
  let isOpen = true
  let closePromise: Promise<void> | null = null
  const encoder = new TextEncoder()

  const safeWrite = async (data: string): Promise<boolean> => {
    if (!isOpen) return false
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        writer.write(encoder.encode(data)),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("SSE client stopped reading")), backpressureTimeoutMs)
        }),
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

  const stream: AgentEventStream = {
    get terminalSent() {
      return terminalSent
    },
    get open() {
      return isOpen
    },
    get lastEventId() {
      return eventSeq
    },

    async emit(event: AgentEvent): Promise<void> {
      // Re-parse at the port boundary so a cast from an untrusted integration
      // cannot write malformed protocol data to the client.
      const validated = parseAgentEvent(event)
      if (terminalSent) return
      if (validated.sessionId !== context.sessionId || validated.turnId !== context.turnId) {
        throw new Error("Agent event does not belong to this stream")
      }
      if (validated.eventId <= eventSeq) {
        throw new Error("Agent event ID must increase monotonically")
      }
      eventSeq = validated.eventId
      if (TERMINAL_EVENT_TYPES.has(validated.type)) terminalSent = true
      await safeWrite(`id: ${validated.eventId}\ndata: ${JSON.stringify(validated)}\n\n`)
    },

    async send(event: AgentEvent): Promise<void> {
      await this.emit(event)
    },

    async sendEvent<T extends AgentEvent["type"]>(
      type: T,
      payload: Omit<Extract<AgentEvent, { type: T }>, "protocolVersion" | "sessionId" | "turnId" | "eventId" | "type">,
    ): Promise<void> {
      if (terminalSent) return
      const event = createAgentEvent(context.sessionId, context.turnId, eventSeq + 1, type, payload)
      await this.send(event)
    },

    async heartbeat(): Promise<void> {
      await this.sendEvent("heartbeat", {})
    },

    async close(): Promise<void> {
      if (closePromise) return closePromise
      if (!isOpen) return
      isOpen = false
      closePromise = writer.close().catch(() => undefined)
      await closePromise
    },
  }
  return stream
}

export function createAgentSseWriter(
  writer: WritableStreamDefaultWriter<Uint8Array>,
  context: AgentSseContext,
  initialSeq = 0,
): AgentSseWriter {
  return createAgentEventStream(writer, context, initialSeq)
}
