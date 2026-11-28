import { AppError, type AppErrorOptions } from "@underleaf/contracts/errors"
import type { AgentErrorCode } from "@underleaf/contracts/agent/results"

export class RuntimeError extends AppError<AgentErrorCode> {
  readonly details?: Record<string, unknown>
  constructor(code: AgentErrorCode, message: string, options: AppErrorOptions & { details?: Record<string, unknown> } = {}) {
    super(code, message, options)
    this.name = "RuntimeError"
    this.details = options.details
  }
}

export function hasErrorCode(error: unknown, code: string): boolean {
  return error !== null && typeof error === "object" && "code" in error && error.code === code
}

export function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new RuntimeError("CANCELLED", "Operation cancelled.", { cause: signal.reason })
}
