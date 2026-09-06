import {
  createAgentEvent,
  type AgentEvent,
} from "../../../src/types/agent-protocol"

export interface AgentSseContext {
  sessionId: string
  turnId: string
  nextEventId?: number
}

export interface AgentSseWriter {
  send(data: unknown): Promise<void>
  close(): Promise<void>
  readonly terminalSent: boolean
  readonly open: boolean
}

type RecordValue = Record<string, unknown>

function recordValue(value: unknown): RecordValue {
  return value && typeof value === "object" ? value as RecordValue : {}
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function snapshot(value: RecordValue): RecordValue {
  return {
    ...(typeof value.baseDigest === "string" ? { baseDigest: value.baseDigest } : {}),
    ...(typeof value.documentDigest === "string" ? { documentDigest: value.documentDigest } : {}),
    ...(typeof value.documentRevision === "number" ? { documentRevision: value.documentRevision } : {}),
    ...(typeof value.documentCloudVersion === "number" ? { documentCloudVersion: value.documentCloudVersion } : {}),
  }
}

/**
 * Convert the internal event vocabulary to the versioned wire vocabulary.
 * Keeping this conversion pure makes it possible to verify event identity and
 * terminal-state rules without invoking a Cloudflare request handler.
 */
export function toAgentProtocolEvent(data: unknown, context: AgentSseContext): AgentEvent {
  const raw = recordValue(data)
  const eventId = context.nextEventId ?? 0
  const type = raw.type
  if (type === "turn_started") {
    return createAgentEvent(context.sessionId, context.turnId, eventId, "turn_started", { acceptedAt: Date.now() })
  }
  if (type === "text") {
    return createAgentEvent(context.sessionId, context.turnId, eventId, "assistant_delta", {
      content: typeof raw.content === "string" ? raw.content : "",
      kind: "text",
    })
  }
  if (type === "operation" || type === "operations_applied") {
    const operations = type === "operation"
      ? [recordValue(raw.operation)]
      : Array.isArray(raw.operations)
        ? raw.operations.filter((operation): operation is RecordValue => !!operation && typeof operation === "object")
        : []
    return createAgentEvent(context.sessionId, context.turnId, eventId, "operation_batch", {
      operations,
      snapshot: snapshot(raw),
    })
  }
  if (type === "question") {
    return createAgentEvent(context.sessionId, context.turnId, eventId, "question", {
      questionId: stringValue(raw.questionId) ?? crypto.randomUUID(),
      question: stringValue(raw.question) ?? "Please provide the missing information.",
      ...(Array.isArray(raw.options) ? { options: raw.options.filter((option): option is string => typeof option === "string") } : {}),
      ...(stringValue(raw.resumeToken) ? { resumeToken: raw.resumeToken as string } : {}),
    })
  }
  if (type === "compile_request") {
    return createAgentEvent(context.sessionId, context.turnId, eventId, "compile_requested", {
      resumeToken: stringValue(raw.resumeToken) ?? crypto.randomUUID(),
      attempt: Math.max(1, typeof raw.attempt === "number" ? raw.attempt : 1),
      snapshot: snapshot(raw),
    })
  }
  if (type === "continuation_available") {
    return createAgentEvent(context.sessionId, context.turnId, eventId, "continuation_available", {
      resumeToken: stringValue(raw.resumeToken) ?? stringValue(raw.token) ?? crypto.randomUUID(),
      reason: raw.reason === "timeout" ? "timeout" : "step_limit",
      expiresAt: typeof raw.expiresAt === "number" && raw.expiresAt > 0 ? raw.expiresAt : Date.now() + 600_000,
      snapshot: snapshot(raw),
    })
  }
  if (type === "complete") {
    return createAgentEvent(context.sessionId, context.turnId, eventId, "turn_finished", {
      outcome: "completed",
      message: stringValue(raw.message) ?? "Done.",
      snapshot: snapshot(raw),
    })
  }
  if (type === "cancelled") {
    return createAgentEvent(context.sessionId, context.turnId, eventId, "turn_cancelled", {
      message: stringValue(raw.message) ?? "Agent turn cancelled.",
      snapshot: snapshot(raw),
    })
  }
  if (type === "error") {
    const code = stringValue(raw.code) ?? (stringValue(raw.message)?.startsWith("MODEL_") ? raw.message as string : "MODEL_UNAVAILABLE")
    return createAgentEvent(context.sessionId, context.turnId, eventId, "turn_failed", {
      code,
      message: stringValue(raw.message) ?? "The agent could not complete this turn.",
      retryable: raw.retryable === true,
      ...(typeof raw.retryAfter === "number" ? { retryAfter: raw.retryAfter } : {}),
      ...(stringValue(raw.traceId) ? { traceId: raw.traceId as string } : {}),
    })
  }
  if (type === "waiting") {
    const outcome = raw.outcome === "waiting_user" || raw.outcome === "waiting_compile" || raw.outcome === "waiting_continue"
      ? raw.outcome
      : "waiting_continue"
    return createAgentEvent(context.sessionId, context.turnId, eventId, "turn_finished", {
      outcome,
      message: stringValue(raw.message) ?? "More input is required to continue.",
    })
  }
  return createAgentEvent(context.sessionId, context.turnId, eventId, "warning", {
    code: type === "tool_error" ? "TOOL_ERROR" : type === "persistence_error" ? "PERSISTENCE_ERROR" : "AGENT_PROGRESS",
    message: stringValue(raw.message) ?? String(type ?? "agent progress"),
    retryable: false,
  })
}

/**
 * Own a response writer and serialize all writes through one queue. The owner
 * closes exactly once after the queue drains; WritableStream writers remain
 * locked while owned, so checking `writer.locked` before close is incorrect.
 */
export function createAgentSseWriter(
  writer: WritableStreamDefaultWriter<Uint8Array>,
  context: AgentSseContext,
  onWriteError?: (error: unknown) => void,
  onEvent?: (event: AgentEvent) => void | Promise<void>,
): AgentSseWriter {
  const encoder = new TextEncoder()
  let streamOpen = true
  let terminal = false
  let closed = false
  let nextEventId = context.nextEventId ?? 0
  let queue: Promise<void> = Promise.resolve()

  const isTerminal = (event: AgentEvent): boolean => event.type === "turn_finished" || event.type === "turn_failed" || event.type === "turn_cancelled"

  const send = async (data: unknown): Promise<void> => {
    const write = queue.then(async () => {
      if (!streamOpen || terminal) return
      const event = toAgentProtocolEvent(data, { ...context, nextEventId: nextEventId++ })
      try {
        // Do not await `writer.ready` before the first write. A TransformStream
        // used by Pages can report backpressure until the Response consumer
        // starts reading, which would deadlock the request before it can
        // return its stream. The serialized write queue still provides
        // backpressure once the stream is flowing.
        await writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        await onEvent?.(event)
        if (isTerminal(event)) terminal = true

        // Questions, compile requests, and continuation offers are resumable
        // boundaries. Emit their explicit protocol event and one terminal
        // waiting outcome so clients never need to infer lifecycle from EOF.
        const rawType = recordValue(data).type
        if (rawType === "question" || rawType === "compile_request" || rawType === "continuation_available") {
          const outcome = rawType === "question" ? "waiting_user" : rawType === "compile_request" ? "waiting_compile" : "waiting_continue"
          const waiting = createAgentEvent(context.sessionId, context.turnId, nextEventId++, "turn_finished", {
            outcome,
            message: outcome === "waiting_user" ? "Waiting for your answer." : outcome === "waiting_compile" ? "Waiting for compilation diagnostics." : "More work is available to continue.",
          })
          await writer.write(encoder.encode(`data: ${JSON.stringify(waiting)}\n\n`))
          await onEvent?.(waiting)
          terminal = true
        }
      } catch (error) {
        streamOpen = false
        terminal = true
        onWriteError?.(error)
        throw error
      }
    })
    queue = write.catch(() => {})
    return write
  }

  const close = async (): Promise<void> => {
    if (closed) return
    closed = true
    await queue
    streamOpen = false
    await writer.close().catch((error) => onWriteError?.(error))
  }

  return {
    send,
    close,
    get terminalSent() { return terminal },
    get open() { return streamOpen },
  }
}
