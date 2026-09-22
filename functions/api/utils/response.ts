/** Shared response and CORS contracts for API endpoints. */

const ALLOWED_METHODS = "GET, POST, OPTIONS, DELETE, PUT, PATCH"

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": ALLOWED_METHODS,
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-user-id, x-upload-type, x-filename, x-draft-id",
}

export function isAllowedOrigin(origin?: string | null): boolean {
  // Electron pages loaded from file: serialize their origin as `null`. It is
  // deliberately allowed here because the desktop client must send the
  // HttpOnly API cookie cross-origin.
  if (origin === "null" || origin === "app://underleaf") return true
  if (!origin || origin === "*") return false
  try {
    const url = new URL(origin)
    if ((url.protocol === "http:" || url.protocol === "https:") && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) return true
    if (url.protocol === "https:" && (url.hostname === "underleaf.xyz" || url.hostname.endsWith(".underleaf.xyz"))) return true
  } catch {
    return false
  }
  return false
}

export function getCorsHeaders(requestOrigin?: string | null): Record<string, string> {
  const headers: Record<string, string> = { ...corsHeaders }
  if (isAllowedOrigin(requestOrigin)) {
    headers["Access-Control-Allow-Origin"] = requestOrigin!
    headers["Access-Control-Allow-Credentials"] = "true"
    headers.Vary = "Origin"
  }
  return headers
}

export type ApiErrorCode =
  | "ACCOUNT_REQUIRED"
  | "INVALID_REQUEST"
  | "INVALID_JSON"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "METHOD_NOT_ALLOWED"

export interface ProblemBody {
  error: string
  code: ApiErrorCode | string
  details?: unknown
}

/** Serialize a JSON response with the default public CORS contract. */
export function json<T>(data: T, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders, ...headers },
  })
}

/** Serialize a stable problem envelope. Details are intentionally optional. */
export function problem(
  message: string,
  status: number,
  code: ApiErrorCode | string,
  headers?: Record<string, string>,
  details?: unknown,
): Response {
  const body: ProblemBody = { error: message, code }
  if (details !== undefined) body.details = details
  return json(body, status, headers)
}

export function unauthorized(headers?: Record<string, string>, message = "Authentication required"): Response {
  return problem(message, 401, "ACCOUNT_REQUIRED", headers)
}

export function rateLimited(retryAfter: number | null | undefined, headers?: Record<string, string>): Response {
  const retry = retryAfter ?? 60
  return json({ error: "Rate limit exceeded", code: "RATE_LIMITED", retryAfter }, 429, {
    "Retry-After": String(retry),
    ...headers,
  })
}

export function methodNotAllowed(allow?: string, headers?: Record<string, string>): Response {
  return problem("Method not allowed", 405, "METHOD_NOT_ALLOWED", {
    ...(allow ? { Allow: allow } : {}),
    ...headers,
  })
}
