export type AgentModelErrorCode =
  | "AGENT_ABORTED"
  | "MODEL_TIMEOUT"
  | "MODEL_RATE_LIMITED"
  | "MODEL_UNAVAILABLE"
  | "MODEL_EMPTY_RESPONSE"
  | "MODEL_MALFORMED_TOOL_CALL"
  | "MODEL_UNSUPPORTED_FINISH_REASON"
  | "MODEL_ATTACHMENT_UNAVAILABLE"
  | "MODEL_MEDIA_UNSUPPORTED"

/** Stable provider failures that the API can safely expose to clients. */
export class AgentModelError extends Error {
  readonly code: AgentModelErrorCode
  readonly retryable: boolean
  readonly status?: number

  constructor(code: AgentModelErrorCode, message: string = code, options?: { retryable?: boolean; status?: number; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause })
    this.name = "AgentModelError"
    this.code = code
    this.retryable = options?.retryable ?? (
      code === "AGENT_ABORTED"
      || code === "MODEL_TIMEOUT"
      || code === "MODEL_RATE_LIMITED"
      || code === "MODEL_UNAVAILABLE"
    )
    this.status = options?.status
  }
}

export function createAgentAbortError(): AgentModelError {
  return new AgentModelError("AGENT_ABORTED", "AGENT_ABORTED")
}

/** Collapse SDK/provider-specific errors into a stable public outcome. */
export function normalizeAgentModelError(error: unknown): AgentModelError {
  if (error instanceof AgentModelError) return error
  const candidate = error as { status?: unknown; name?: unknown; message?: unknown } | null
  const message = typeof candidate?.message === "string" ? candidate.message : String(error ?? "")
  const status = typeof candidate?.status === "number" ? candidate.status : undefined
  if (isAbortLike(error)) return createAgentAbortError()
  if (candidate?.name === "TimeoutError" || candidate?.name === "APIConnectionTimeoutError" || /timed? ?out|timeout/i.test(message)) {
    return new AgentModelError("MODEL_TIMEOUT", "The AI model took too long to respond.", { retryable: true, status })
  }
  if (status === 429 || /429|rate limit|quota|too many requests/i.test(message)) {
    return new AgentModelError("MODEL_RATE_LIMITED", "The AI model is temporarily rate limited.", { retryable: true, status })
  }
  if (status === 408 || status === 409 || (status !== undefined && status >= 500) || /unavailable|overloaded|connection|network/i.test(message)) {
    return new AgentModelError("MODEL_UNAVAILABLE", "The AI model is temporarily unavailable.", { retryable: true, status })
  }
  return new AgentModelError("MODEL_UNAVAILABLE", "The AI model could not complete this turn.", { retryable: false, status, cause: error })
}

export function isAbortLike(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const candidate = error as { name?: unknown; code?: unknown; message?: unknown }
  return candidate.name === "AbortError" || candidate.code === "ABORT_ERR" || candidate.message === "AGENT_ABORTED"
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAgentAbortError()
}
