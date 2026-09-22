import { getApiCredentials, getApiUrl } from "@/lib/api-url"
import { decodeAgentEvent, SseParser } from "@/lib/agent-stream"
import type {
  AgentAnswerRequest,
  AgentCompileResultRequest,
  AgentContinueRequest,
  AgentEvent,
  AgentSessionPayload,
  AgentStartQueuedRequest,
  AgentStartRequest,
  AgentTurnRecoveryPayload,
} from "@/contracts/agent/protocol"
import {
  agentSessionPayloadSchema,
  agentTurnRecoveryPayloadSchema,
  agentTurnSnapshotRecoverySchema,
  type AgentTurnSnapshotRecovery,
} from "@/contracts/agent/protocol"

export type AgentRequestPayload =
  | AgentStartRequest
  | AgentStartQueuedRequest
  | AgentAnswerRequest
  | AgentCompileResultRequest
  | AgentContinueRequest

export interface AgentStreamResult {
  turnId: string
  receivedTerminal: boolean
  receivedEvent: boolean
  malformedEvents: number
}

export interface AgentStreamOptions {
  sessionId: string
  turnId?: string
  signal: AbortSignal
  isCurrent?: () => boolean
  onEvent: (event: AgentEvent) => void
}

export function postAgentRequest(
  payload: AgentRequestPayload,
  userId: string,
  signal: AbortSignal,
): Promise<Response> {
  return fetch(getApiUrl("/api/agent"), {
    method: "POST",
    credentials: getApiCredentials(),
    headers: {
      "Content-Type": "application/json",
      "x-user-id": userId,
    },
    body: JSON.stringify(payload),
    signal,
  })
}

export async function consumeAgentStream(
  response: Response,
  options: AgentStreamOptions,
): Promise<AgentStreamResult> {
  const { sessionId, turnId: initialTurnId = "", signal, isCurrent, onEvent } = options
  const body = response.body
  if (!body) return { turnId: initialTurnId, receivedTerminal: false, receivedEvent: false, malformedEvents: 0 }

  const reader = body.getReader()
  const parser = new SseParser()
  const decoder = new TextDecoder()
  let turnId = initialTurnId
  let receivedTerminal = false
  let receivedEvent = false
  let malformedEvents = 0

  const applyRecords = (records: Array<{ data: string }>) => {
    for (const record of records) {
      const event = decodeAgentEvent(record.data)
      if (!event) {
        malformedEvents += 1
        continue
      }
      if (event.sessionId !== sessionId || (turnId && event.turnId !== turnId)) continue
      receivedEvent = true
      turnId = event.turnId
      onEvent(event)
      if (event.type === "turn_finished" || event.type === "turn_failed" || event.type === "turn_cancelled") {
        receivedTerminal = true
      }
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (signal.aborted || isCurrentInvalid()) {
        await reader.cancel().catch(() => undefined)
        return { turnId, receivedTerminal, receivedEvent, malformedEvents }
      }
      if (done) break
      applyRecords(parser.feed(decoder.decode(value, { stream: true })))
    }

    if (!signal.aborted && !isCurrentInvalid()) {
      applyRecords([...parser.feed(decoder.decode()), ...parser.flush()])
    }
  } finally {
    reader.releaseLock()
  }

  return { turnId, receivedTerminal, receivedEvent, malformedEvents }

  function isCurrentInvalid(): boolean {
    return isCurrent?.() === false
  }
}

export async function fetchTurnRecovery(
  sessionId: string,
  turnId: string,
  userId: string,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(getApiUrl(`/api/sessions/${sessionId}/turns/${turnId}?includeSnapshot=true`), {
    credentials: getApiCredentials(),
    headers: { "x-user-id": userId },
    signal,
  })
}

export async function readTurnRecovery(response: Response): Promise<AgentTurnRecoveryPayload> {
  const payload: unknown = await response.json()
  return agentTurnRecoveryPayloadSchema.parse(payload)
}

export async function readSessionPayload(response: Response): Promise<AgentSessionPayload> {
  const payload: unknown = await response.json()
  return agentSessionPayloadSchema.parse(payload)
}

export async function readTurnSnapshotRecovery(response: Response): Promise<AgentTurnSnapshotRecovery> {
  const payload: unknown = await response.json()
  return agentTurnSnapshotRecoverySchema.parse(payload)
}
