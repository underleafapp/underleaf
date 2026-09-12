import { HTTPException } from "hono/http-exception"
import type { ErrorHandler, NotFoundHandler } from "hono"
import { isAppError, type AppError } from "@underleaf/contracts/errors"
import { getCorsHeaders, problem } from "../utils/response"
import type { ApiHonoEnv } from "../types/hono"
import { traceResponse } from "./observability"

function statusForDomainError(error: AppError): number {
  if (typeof error.status === "number" && error.status >= 400 && error.status <= 599) return error.status
  switch (error.code) {
    case "AUTH_REQUIRED":
    case "AUTH_INVALID":
    case "AUTH_EXPIRED":
      return 401
    case "AUTH_PROVIDER_FAILED":
      return 502
    case "DOCUMENT_NOT_FOUND":
      return 404
    case "DOCUMENT_INVALID":
      return 400
    case "DOCUMENT_CONFLICT":
      return 409
    case "DOCUMENT_UNSUPPORTED":
      return 415
    case "DOCUMENT_STORAGE_UNAVAILABLE":
      return 503
    case "AGENT_ABORTED":
      return 400
    case "AGENT_PROTOCOL_UNSUPPORTED":
      return 400
    case "AGENT_SESSION_NOT_FOUND":
      return 404
    case "AGENT_TURN_FAILED":
      return 500
    case "MODEL_RATE_LIMITED":
      return 429
    case "MODEL_TIMEOUT":
      return 504
    case "MODEL_UNAVAILABLE":
      return 503
    case "MODEL_ATTACHMENT_UNAVAILABLE":
      return 422
    case "MODEL_MEDIA_UNSUPPORTED":
      return 415
    case "MODEL_EMPTY_RESPONSE":
    case "MODEL_MALFORMED_TOOL_CALL":
    case "MODEL_UNSUPPORTED_FINISH_REASON":
      return 502
    case "UPLOAD_TOO_LARGE":
      return 413
    case "UPLOAD_UNSUPPORTED":
      return 415
    case "UPLOAD_INVALID":
      return 400
    case "UPLOAD_ABORTED":
      return 400
    case "UPLOAD_FAILED":
      return 502
    case "EXPORT_INVALID_DOCUMENT":
      return 400
    case "EXPORT_ENGINE_UNAVAILABLE":
      return 503
    case "EXPORT_TIMEOUT":
      return 504
    case "EXPORT_FAILED":
      return 500
    case "CONFIG_INVALID":
      return 500
    case "DATA_ACCESS_FAILED":
      return 503
    default:
      return 500
  }
}

interface ErrorMapping {
  status: number
  code: string
  message: string
  headers?: Record<string, string>
}

function responseHeaders(response: Response): Record<string, string> {
  const headers: Record<string, string> = {}
  const safeHeaders = new Set(["allow", "retry-after", "www-authenticate"])
  response.headers.forEach((value, key) => {
    if (!safeHeaders.has(key) && !key.startsWith("x-")) return
    headers[key] = value
  })
  return headers
}

function mapError(error: unknown): ErrorMapping {
  if (isAppError(error)) {
    return {
      status: statusForDomainError(error),
      code: error.code,
      message: error.message,
    }
  }
  if (error instanceof HTTPException) {
    const response = error.getResponse()
    return {
      status: error.status,
      code: error.status === 404 ? "NOT_FOUND" : "HTTP_ERROR",
      message: error.message || `Request failed (${error.status})`,
      headers: responseHeaders(response),
    }
  }
  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message: "Internal server error",
  }
}

function logUnknown(error: unknown, c: Parameters<ErrorHandler<ApiHonoEnv>>[1], mapping: ErrorMapping): void {
  const logger = c.get("logger")
  logger.error("request error", {
    error,
    statusCode: mapping.status,
    code: mapping.code,
    durationMs: Date.now() - c.get("requestStart"),
  })
}

function withErrorCors(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(getCorsHeaders(origin))) {
    headers.set(name, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

/** Convert domain/HTTP exceptions and unknown failures at one API edge. */
export const onError: ErrorHandler<ApiHonoEnv> = (error, c) => {
  const mapping = mapError(error)
  if (!isAppError(error) && !(error instanceof HTTPException)) logUnknown(error, c, mapping)
  // The observability middleware resumes after Hono converts the exception
  // into this response and owns the single span completion. Ending it here as
  // well produces duplicate lifecycle calls and can flush the same span twice.
  const response = problem(mapping.message, mapping.status, mapping.code, mapping.headers)
  return withErrorCors(traceResponse(c, response), c.req.header("Origin") ?? null)
}

export const notFound: NotFoundHandler<ApiHonoEnv> = (c) => {
  return withErrorCors(traceResponse(c, problem("Not Found", 404, "NOT_FOUND")), c.req.header("Origin") ?? null)
}
