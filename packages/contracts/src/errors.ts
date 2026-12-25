/** Stable application failures. HTTP/provider details belong to edge adapters. */
export type UploadErrorCode = "UPLOAD_ABORTED" | "UPLOAD_INVALID" | "UPLOAD_TOO_LARGE" | "UPLOAD_UNSUPPORTED" | "UPLOAD_FAILED"

export interface AppErrorOptions {
  cause?: unknown
  retryable?: boolean
  status?: number
}

/** Base error shared by use cases and adapters without a runtime dependency. */
export class AppError<Code extends string = string> extends Error {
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

export class UploadDomainError extends AppError<UploadErrorCode> { constructor(code: UploadErrorCode, message: string = code, options?: AppErrorOptions) { super(code, message, options); this.name = "UploadDomainError" } }
