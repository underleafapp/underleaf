import { AGENT_PROTOCOL_VERSION, agentEventSchema, agentRequestSchema, agentTurnStatusSchema, type AgentEvent, type AgentRequest } from "@underleaf/contracts/agent/protocol"
import { AGENT_ERROR_SCHEMA, type AgentErrorCode } from "@underleaf/contracts/agent/results"
import { RuntimeError, checkAbort } from "../errors"
import type { AuthService } from "../auth/service"
import type { FetchPort } from "../cloud/http"
import { z } from "zod"

const MAX_AGENT_STREAM_BYTES = 12_000_000
const STREAM_TIMEOUT_MS = 15 * 60_000
const replaySchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  sessionId: z.string().min(1),
  turnId: z.string().min(1),
  draftId: z.string().min(1),
  status: agentTurnStatusSchema,
  acknowledged: z.boolean(),
}).passthrough()

function errorCode(value: unknown, status: number): AgentErrorCode {
  const parsed = AGENT_ERROR_SCHEMA.shape.code.safeParse(value)
  if (parsed.success) return parsed.data
  if (status === 401) return "AUTH_REQUIRED"
  if (status === 403) return "FORBIDDEN"
  if (status === 404) return "TARGET_NOT_FOUND"
  if (status === 409) return "CONFLICT"
  if (status === 402) return "QUOTA_EXCEEDED"
  return status >= 500 || status === 429 ? "STORAGE_UNAVAILABLE" : "INVALID_INPUT"
}

async function responseText(response: Response, maximum: number): Promise<string> {
  if (!response.body) return ""
  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let size = 0, text = ""
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) return text + decoder.decode()
      size += chunk.value.byteLength
      if (size > maximum) throw new RuntimeError("INVALID_INPUT", "The AI response exceeds the supported size.")
      text += decoder.decode(chunk.value, { stream: true })
    }
  } catch (cause) {
    if (cause instanceof RuntimeError) throw cause
    throw new RuntimeError("INTERNAL", "Underleaf returned an unreadable AI response.", { cause })
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

function serverError(response: Response, text: string): RuntimeError {
  let data: unknown
  try { data = JSON.parse(text) } catch { data = undefined }
  const record = data && typeof data === "object" ? data as Record<string, unknown> : {}
  const structured = record.error && typeof record.error === "object" ? record.error as Record<string, unknown> : record
  const code = errorCode(structured.code, response.status)
  const message = typeof structured.message === "string" ? structured.message : typeof structured.error === "string" ? structured.error : "The Underleaf AI request failed."
  const retryable = typeof structured.retryable === "boolean" ? structured.retryable : response.status >= 500 || response.status === 429
  return new RuntimeError(code, message.slice(0, 2000), { status: response.status, retryable, details: { ...(typeof structured.code === "string" ? { serverCode: structured.code.slice(0, 128) } : {}) } })
}

function eventFromFrame(frame: string): AgentEvent | null {
  const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n")
  if (!data) return null
  let value: unknown
  try { value = JSON.parse(data) }
  catch (cause) { throw new RuntimeError("INTERNAL", "Underleaf returned a malformed AI event.", { cause }) }
  const parsed = agentEventSchema.safeParse(value)
  if (!parsed.success) throw new RuntimeError("INTERNAL", "Underleaf returned an unsupported AI event.", { details: { issues: parsed.error.issues } })
  return parsed.data
}

async function consumeEvents(response: Response, expected: { sessionId: string; turnId: string }, signal?: AbortSignal): Promise<void> {
  if (!response.body) return
  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let buffer = "", bytes = 0
  try {
    for (;;) {
      checkAbort(signal)
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > MAX_AGENT_STREAM_BYTES) throw new RuntimeError("INVALID_INPUT", "The AI event stream exceeded the supported size.")
      buffer += decoder.decode(chunk.value, { stream: true })
      if (buffer.length > 1_000_000) throw new RuntimeError("INVALID_INPUT", "An AI event exceeded the supported size.")
      let boundary: number
      while ((boundary = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const frame = buffer.slice(0, boundary)
        const separator = /^\r?\n\r?\n/.exec(buffer.slice(boundary))?.[0].length ?? 2
        buffer = buffer.slice(boundary + separator)
        const event = eventFromFrame(frame)
        if (event && (event.sessionId !== expected.sessionId || event.turnId !== expected.turnId)) {
          throw new RuntimeError("INTERNAL", "Underleaf returned an AI event for a different turn.")
        }
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) {
      const event = eventFromFrame(buffer)
      if (event && (event.sessionId !== expected.sessionId || event.turnId !== expected.turnId)) {
        throw new RuntimeError("INTERNAL", "Underleaf returned an AI event for a different turn.")
      }
    }
  } catch (cause) {
    if (cause instanceof RuntimeError) throw cause
    checkAbort(signal)
    throw new RuntimeError("STORAGE_UNAVAILABLE", "The Underleaf AI stream ended before it could be read.", { cause, retryable: true })
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

/** Send the existing v3 request and consume its bounded SSE stream or idempotent JSON replay. */
export async function postAgentRequest(
  auth: AuthService,
  fetchPort: FetchPort,
  profileName: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<void> {
  const parsedRequest = agentRequestSchema.safeParse(body)
  if (!parsedRequest.success || parsedRequest.data.type === "start_queued") {
    throw new RuntimeError("INVALID_INPUT", "The AI turn request does not match the supported protocol.")
  }
  const request: AgentRequest = parsedRequest.data
  if (request.type === "start" && request.turnId.length > 256) throw new RuntimeError("INVALID_INPUT", "The AI turn identity exceeds the supported size.")
  const connection = await auth.access(profileName, signal)
  const requestSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(STREAM_TIMEOUT_MS)])
    : AbortSignal.timeout(STREAM_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetchPort(new URL("/api/agent", connection.profile.apiUrl), {
      method: "POST",
      headers: { accept: "text/event-stream, application/json", authorization: `Bearer ${connection.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: requestSignal,
      redirect: "error",
    })
  } catch (cause) {
    checkAbort(signal)
    throw new RuntimeError(requestSignal.aborted ? "TIMEOUT" : "STORAGE_UNAVAILABLE", requestSignal.aborted ? "The AI turn is still running. Recover it using the same operation ID." : "Unable to reach Underleaf. Recover the AI turn using the same operation ID.", { cause, retryable: true })
  }
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? ""
  if (!response.ok) throw serverError(response, await responseText(response, 1_000_000))
  if (contentType.includes("text/event-stream")) {
    await consumeEvents(response, { sessionId: request.sessionId, turnId: request.turnId }, signal)
    return
  }
  const bodyText = await responseText(response, 1_000_000)
  let responseBody: unknown
  try { responseBody = JSON.parse(bodyText) }
  catch (cause) { throw new RuntimeError("INTERNAL", "Underleaf returned an invalid AI replay response.", { cause }) }
  const replay = replaySchema.safeParse(responseBody)
  if (!replay.success || replay.data.sessionId !== request.sessionId || replay.data.turnId !== request.turnId || replay.data.draftId !== request.draftId) {
    throw new RuntimeError("INTERNAL", "Underleaf returned an AI replay for a different turn.", { details: { issues: replay.success ? undefined : replay.error.issues } })
  }
}

export function fetchPortFromGlobal(): FetchPort { return fetch }
