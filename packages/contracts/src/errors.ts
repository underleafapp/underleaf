/** Stable application failures. HTTP/provider details belong to edge adapters. */
export type DocumentErrorCode =
  | "DOCUMENT_INVALID" | "DOCUMENT_NOT_FOUND" | "DOCUMENT_CONFLICT"
  | "DOCUMENT_UNSUPPORTED" | "DOCUMENT_STORAGE_UNAVAILABLE"
export type AgentErrorCode =
  | "AGENT_ABORTED" | "AGENT_PROTOCOL_UNSUPPORTED" | "AGENT_SESSION_NOT_FOUND" | "AGENT_TURN_FAILED"
  | "MODEL_TIMEOUT" | "MODEL_RATE_LIMITED" | "MODEL_UNAVAILABLE" | "MODEL_EMPTY_RESPONSE"
  | "MODEL_MALFORMED_TOOL_CALL" | "MODEL_UNSUPPORTED_FINISH_REASON"
  | "MODEL_ATTACHMENT_UNAVAILABLE" | "MODEL_MEDIA_UNSUPPORTED"
export type UploadErrorCode = "UPLOAD_ABORTED" | "UPLOAD_INVALID" | "UPLOAD_TOO_LARGE" | "UPLOAD_UNSUPPORTED" | "UPLOAD_FAILED"
export type ExportErrorCode = "EXPORT_INVALID_DOCUMENT" | "EXPORT_ENGINE_UNAVAILABLE" | "EXPORT_TIMEOUT" | "EXPORT_FAILED"
export type AuthErrorCode = "AUTH_REQUIRED" | "AUTH_INVALID" | "AUTH_EXPIRED" | "AUTH_PROVIDER_FAILED"
export type ConfigErrorCode = "CONFIG_INVALID"
export type DataErrorCode = "DATA_ACCESS_FAILED"
export type AppErrorCode = DocumentErrorCode | AgentErrorCode | UploadErrorCode | ExportErrorCode | AuthErrorCode | ConfigErrorCode | DataErrorCode

export interface AppErrorOptions {
  cause?: unknown
  retryable?: boolean
  status?: number
}

/** Base error shared by use cases and adapters without a runtime dependency. */
export class AppError<Code extends string = AppErrorCode> extends Error {
  readonly code: Code
  readonly retryable: boolean
  readonly status?: number

  constructor(code: Code, message: string = code, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "AppError"
    this.code = code
    this.retryable = options.retryable ?? false
    this.status = options.status
  }
}

export class DocumentDomainError extends AppError<DocumentErrorCode> { constructor(code: DocumentErrorCode, message: string = code, options?: AppErrorOptions) { super(code, message, options); this.name = "DocumentDomainError" } }
export class AgentDomainError extends AppError<AgentErrorCode> { constructor(code: AgentErrorCode, message: string = code, options?: AppErrorOptions) { super(code, message, options); this.name = "AgentDomainError" } }
export class UploadDomainError extends AppError<UploadErrorCode> { constructor(code: UploadErrorCode, message: string = code, options?: AppErrorOptions) { super(code, message, options); this.name = "UploadDomainError" } }
export class ExportDomainError extends AppError<ExportErrorCode> { constructor(code: ExportErrorCode, message: string = code, options?: AppErrorOptions) { super(code, message, options); this.name = "ExportDomainError" } }
export class AuthDomainError extends AppError<AuthErrorCode> { constructor(code: AuthErrorCode, message: string = code, options?: AppErrorOptions) { super(code, message, options); this.name = "AuthDomainError" } }
export class ConfigDomainError extends AppError<ConfigErrorCode> { constructor(message: string, options?: AppErrorOptions) { super("CONFIG_INVALID", message, options); this.name = "ConfigDomainError" } }
export class DataAccessError extends AppError<DataErrorCode> { constructor(message = "Database operation failed", options?: AppErrorOptions) { super("DATA_ACCESS_FAILED", message, options); this.name = "DataAccessError" } }

/** Structural fallback also recognizes errors crossing a separately bundled client/server copy. */
export function isAppError(error: unknown): error is AppError {
  if (error instanceof AppError) return true
  if (!error || typeof error !== "object") return false
  const value = error as Record<string, unknown>
  return typeof value.code === "string" && typeof value.message === "string" && typeof value.retryable === "boolean"
}

export const isDomainError = isAppError
export type DomainError<Code extends string = AppErrorCode> = AppError<Code>
