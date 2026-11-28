/** Stable domain failure codes shared by adapters at the runtime edges. */
export type DocumentErrorCode =
  | 'DOCUMENT_INVALID'
  | 'DOCUMENT_NOT_FOUND'
  | 'DOCUMENT_CONFLICT'
  | 'DOCUMENT_UNSUPPORTED'
  | 'DOCUMENT_STORAGE_UNAVAILABLE';

export type AgentErrorCode =
  | 'AGENT_ABORTED'
  | 'AGENT_PROTOCOL_UNSUPPORTED'
  | 'AGENT_SESSION_NOT_FOUND'
  | 'AGENT_TURN_FAILED'
  | 'MODEL_TIMEOUT'
  | 'MODEL_RATE_LIMITED'
  | 'MODEL_UNAVAILABLE'
  | 'MODEL_EMPTY_RESPONSE'
  | 'MODEL_MALFORMED_TOOL_CALL'
  | 'MODEL_UNSUPPORTED_FINISH_REASON'
  | 'MODEL_ATTACHMENT_UNAVAILABLE'
  | 'MODEL_MEDIA_UNSUPPORTED';

export type UploadErrorCode =
  | 'UPLOAD_ABORTED'
  | 'UPLOAD_INVALID'
  | 'UPLOAD_TOO_LARGE'
  | 'UPLOAD_UNSUPPORTED'
  | 'UPLOAD_FAILED';

export type ExportErrorCode =
  | 'EXPORT_INVALID_DOCUMENT'
  | 'EXPORT_ENGINE_UNAVAILABLE'
  | 'EXPORT_TIMEOUT'
  | 'EXPORT_FAILED';

export type AuthErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_INVALID'
  | 'AUTH_EXPIRED'
  | 'AUTH_PROVIDER_FAILED';

export type ConfigErrorCode = 'CONFIG_INVALID';

export interface DomainErrorOptions {
  cause?: unknown;
  retryable?: boolean;
  status?: number;
}

/** Base error that preserves a stable code while keeping transport concerns out. */
export class DomainError<Code extends string = string> extends Error {
  readonly code: Code;
  readonly retryable: boolean;
  readonly status?: number;

  constructor(code: Code, message: string = code, options: DomainErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'DomainError';
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.status = options.status;
  }
}

export class DocumentDomainError extends DomainError<DocumentErrorCode> {
  constructor(code: DocumentErrorCode, message: string = code, options?: DomainErrorOptions) {
    super(code, message, options);
    this.name = 'DocumentDomainError';
  }
}

export class AgentDomainError extends DomainError<AgentErrorCode> {
  constructor(code: AgentErrorCode, message: string = code, options?: DomainErrorOptions) {
    super(code, message, options);
    this.name = 'AgentDomainError';
  }
}

export class UploadDomainError extends DomainError<UploadErrorCode> {
  constructor(code: UploadErrorCode, message: string = code, options?: DomainErrorOptions) {
    super(code, message, options);
    this.name = 'UploadDomainError';
  }
}

export class ExportDomainError extends DomainError<ExportErrorCode> {
  constructor(code: ExportErrorCode, message: string = code, options?: DomainErrorOptions) {
    super(code, message, options);
    this.name = 'ExportDomainError';
  }
}

export class AuthDomainError extends DomainError<AuthErrorCode> {
  constructor(code: AuthErrorCode, message: string = code, options?: DomainErrorOptions) {
    super(code, message, options);
    this.name = 'AuthDomainError';
  }
}

export class ConfigDomainError extends DomainError<ConfigErrorCode> {
  constructor(message: string, options?: DomainErrorOptions) {
    super('CONFIG_INVALID', message, options);
    this.name = 'ConfigDomainError';
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
