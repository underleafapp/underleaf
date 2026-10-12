import { AGENT_ERROR_CODES, type AgentErrorCode } from "@underleaf/contracts/agent/results"

export class ApplicationServiceError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
    readonly retryable = false,
    readonly recoveryAction?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message)
    this.name = "ApplicationServiceError"
  }
}

/** Preserve typed adapter failures while translating unknown errors at the port boundary. */
export function normalizeAdapterError(
  error: unknown,
  fallbackMessage = "The document service could not complete the request.",
): ApplicationServiceError {
  if (error instanceof ApplicationServiceError) return error
  if (error && typeof error === "object") {
    const candidate = error as {
      code?: unknown
      message?: unknown
      retryable?: unknown
      recoveryAction?: unknown
      details?: unknown
    }
    if (typeof candidate.code === "string" && AGENT_ERROR_CODES.includes(candidate.code as AgentErrorCode)) {
      return new ApplicationServiceError(
        candidate.code as AgentErrorCode,
        typeof candidate.message === "string" ? candidate.message : candidate.code,
        candidate.retryable === true,
        typeof candidate.recoveryAction === "string" ? candidate.recoveryAction : undefined,
        candidate.details && typeof candidate.details === "object" && !Array.isArray(candidate.details)
          ? candidate.details as Record<string, unknown>
          : undefined,
      )
    }
  }
  return new ApplicationServiceError("STORAGE_UNAVAILABLE", fallbackMessage, true)
}
