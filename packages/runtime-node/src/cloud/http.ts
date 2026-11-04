import { z } from "zod"
import { AGENT_ERROR_SCHEMA } from "@underleaf/contracts/agent/results"
import { RuntimeError, checkAbort } from "../errors"

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
const MAX_RESPONSE_BYTES = 50 * 1024 * 1024

export type FetchPort = typeof fetch
export interface CloudRequestOptions {
  method?: string
  body?: unknown
  accessToken?: string
  signal?: AbortSignal
}

/** Same-origin, bounded HTTP transport for the authenticated Underleaf API. */
export class CloudHttp {
  constructor(
    readonly origin: string,
    private readonly fetchPort: FetchPort = fetch,
    private readonly timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  ) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
      throw new RuntimeError("INVALID_INPUT", "The Underleaf request timeout must be a positive integer.")
    }
  }

  async request<T>(route: string, schema: z.ZodType<T>, options: CloudRequestOptions = {}): Promise<T> {
    checkAbort(options.signal)
    const url = new URL(route, this.origin)
    if (url.origin !== this.origin || !url.pathname.startsWith("/api/")) {
      throw new RuntimeError("INVALID_INPUT", "Requests must remain on the configured Underleaf API origin.")
    }

    const method = options.method ?? "GET"
    const operationId = operationIdFromBody(options.body)
    const deadline = AbortSignal.timeout(this.timeoutMs)
    const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline
    let response: Response
    try {
      response = await this.fetchPort(url, {
        method,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        headers: {
          accept: "application/json",
          ...(options.body === undefined ? {} : { "content-type": "application/json" }),
          ...(options.accessToken ? { authorization: `Bearer ${options.accessToken}` } : {}),
        },
        signal,
        redirect: "error",
      })
    } catch (cause) {
      checkAbort(options.signal)
      throw new RuntimeError(
        deadline.aborted ? "TIMEOUT" : "STORAGE_UNAVAILABLE",
        deadline.aborted
          ? "Underleaf did not respond before the request deadline. Recover a write by its operation ID before retrying."
          : "Unable to reach Underleaf. Check the connection and retry using the same operation ID after a write.",
        { cause, retryable: true, ...(operationId ? { details: { operationId } } : {}) },
      )
    }

    const contentLength = Number(response.headers.get("content-length"))
    if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
      const oversized = new RuntimeError("INVALID_INPUT", "The server response exceeds the supported size.")
      if (response.ok && operationId) throw unknownCommit(operationId, oversized)
      if (response.ok) throw oversized
      throw this.responseFailure(response, undefined, oversized)
    }

    let data: unknown
    try {
      const text = await readResponse(response, MAX_RESPONSE_BYTES, signal)
      data = JSON.parse(text) as unknown
    } catch (cause) {
      if (!response.ok) throw this.responseFailure(response, undefined, cause)
      checkAbort(options.signal)
      if (operationId) throw unknownCommit(operationId, cause)
      if (deadline.aborted) {
        throw new RuntimeError("TIMEOUT", "Underleaf timed out while returning its response.", { cause, retryable: true })
      }
      if (cause instanceof RuntimeError && cause.code === "INVALID_INPUT") throw cause
      throw new RuntimeError("INTERNAL", "Underleaf returned an invalid response.", { cause })
    }

    if (!response.ok) throw this.responseFailure(response, data)
    const parsed = schema.safeParse(data)
    if (!parsed.success) {
      if (operationId) throw unknownCommit(operationId, parsed.error)
      throw new RuntimeError("INTERNAL", "Underleaf returned an unsupported response format.", { details: { issues: parsed.error.issues } })
    }
    return parsed.data
  }

  private responseFailure(response: Response, data: unknown, cause?: unknown): RuntimeError {
    const parsed = z.object({ error: AGENT_ERROR_SCHEMA }).safeParse(data)
    if (parsed.success) {
      return new RuntimeError(parsed.data.error.code, parsed.data.error.message, {
        retryable: parsed.data.error.retryable,
        status: response.status,
        details: { ...parsed.data.error.details, ...traceDetails(response) },
        ...(cause === undefined ? {} : { cause }),
      })
    }

    const legacy = z.object({ error: z.string().max(2_000), code: z.string().optional() }).safeParse(data)
    const domainCode = AGENT_ERROR_SCHEMA.shape.code.safeParse(legacy.success ? legacy.data.code : undefined)
    const fallbackCode = response.status === 401
      ? "AUTH_REQUIRED"
      : response.status === 403
        ? "FORBIDDEN"
        : response.status === 409
          ? "CONFLICT"
          : "STORAGE_UNAVAILABLE"
    return new RuntimeError(domainCode.success ? domainCode.data : fallbackCode, legacy.success ? legacy.data.error : fallbackMessage(response.status), {
      status: response.status,
      retryable: response.status >= 500 || response.status === 429 || response.status === 425,
      details: { ...(legacy.success ? { authError: legacy.data.error } : {}), ...traceDetails(response) },
      ...(cause === undefined ? {} : { cause }),
    })
  }
}

async function readResponse(response: Response, maximum: number, signal: AbortSignal): Promise<string> {
  if (!response.body) return ""
  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let size = 0
  let output = ""
  let cancelOnExit = false
  try {
    for (;;) {
      const next = await readWithSignal(reader, signal)
      if (next.done) return output + decoder.decode()
      size += next.value.byteLength
      if (size > maximum) throw new RuntimeError("INVALID_INPUT", "The server response exceeds the supported size.")
      output += decoder.decode(next.value, { stream: true })
    }
  } catch (error) {
    cancelOnExit = true
    throw error
  } finally {
    if (cancelOnExit) {
      void reader.cancel().catch(() => undefined).finally(() => {
        try { reader.releaseLock() } catch { /* A cancelled pending read releases the reader asynchronously. */ }
      })
    } else {
      reader.releaseLock()
    }
  }
}

async function readWithSignal(reader: ReadableStreamDefaultReader<Uint8Array>, signal: AbortSignal): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (signal.aborted) throw signal.reason
  let onAbort: (() => void) | undefined
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(signal.reason)
        signal.addEventListener("abort", onAbort, { once: true })
      }),
    ])
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort)
  }
}

function operationIdFromBody(body: unknown): string | undefined {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return undefined
  const operationId = (body as Record<string, unknown>).operationId
  return typeof operationId === "string" && operationId.length > 0 ? operationId : undefined
}

function unknownCommit(operationId: string, cause: unknown): RuntimeError {
  return new RuntimeError("COMMIT_UNKNOWN", "Underleaf accepted the write, but its receipt could not be validated. Query the operation ID before retrying.", {
    cause,
    retryable: true,
    details: { operationId },
  })
}

function fallbackMessage(status: number): string {
  if (status === 401) return "Sign in to connect this computer to Underleaf."
  if (status === 403) return "This Underleaf connection does not have permission for the requested action."
  if (status === 404) return "The requested Underleaf resource was not found."
  if (status === 409) return "The document changed before the request could be applied."
  if (status === 425) return "The latest document version is not visible yet."
  if (status === 405) return "This Underleaf server does not support the request (HTTP 405). It may be running an older version than this CLI."
  return `The Underleaf request failed (HTTP ${status}).`
}

function traceDetails(response: Response): Record<string, unknown> {
  const traceId = response.headers.get("x-trace-id")
  return traceId ? { traceId } : {}
}
