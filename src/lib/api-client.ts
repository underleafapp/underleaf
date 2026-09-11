import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"

export interface ApiProblem {
  error?: string
  code?: string
  details?: unknown
}

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly traceId?: string
  readonly details?: unknown

  constructor(message: string, status: number, problem: ApiProblem = {}, traceId?: string) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = problem.code
    this.traceId = traceId
    this.details = problem.details
  }
}

export interface ApiRequestOptions extends RequestInit {
  /** Override the default web/desktop cookie policy for a request. */
  credentials?: RequestCredentials
  /** Injectable fetch keeps the transport contract deterministic in tests. */
  fetchImpl?: typeof fetch
  /** Avoid consuming an intentionally empty response body. */
  skipBody?: boolean
}

function defaultCredentials(): RequestCredentials {
  return isDesktop() ? "include" : "same-origin"
}

async function decodeBody(response: Response): Promise<unknown> {
  // A few browser-facing tests and embedded clients provide the historical
  // `{ ok, status, json }` response shape. Accept it at this transport edge;
  // real Fetch responses use `text()` so malformed JSON can still be decoded
  // as a useful problem message.
  const candidate = response as Response & { json?: () => Promise<unknown> }
  if (typeof candidate.text !== "function") {
    return typeof candidate.json === "function" ? await candidate.json() : undefined
  }
  let text: string
  try {
    text = await candidate.text()
  } catch {
    return undefined
  }
  if (!text) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/**
 * Typed API transport used by migrated frontend domains. It owns URL joining,
 * cookie credentials, abort propagation, trace extraction, and stable problem
 * decoding while leaving domain response validation to each client method.
 */
export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { fetchImpl = fetch, skipBody = false, ...requestOptions } = options
  const response = await fetchImpl(getApiUrl(path), {
    ...requestOptions,
    credentials: options.credentials ?? defaultCredentials(),
  })
  const body = skipBody && response.ok ? undefined : await decodeBody(response)
  const traceId = response.headers?.get("x-trace-id") ?? undefined
  if (!response.ok) {
    const problem = body && typeof body === "object" ? body as ApiProblem : {}
    const message = typeof problem.error === "string" ? problem.error : `Request failed (${response.status})`
    throw new ApiError(message, response.status, problem, traceId)
  }
  return body as T
}

export interface AuthMeResponse {
  user: {
    id: string
    email: string
    name: string | null
    avatar_url: string | null
    plan: string
    whitelisted?: number
    onboarding_completed_at?: number | null
  } | null
}

export interface CheckoutResponse {
  checkout_url: string
  session_id: string
}

export interface PortalResponse {
  portal_url: string
}

export interface DocxExportResponse {
  allowed: boolean
  remaining: number
}

export interface SubscriptionResponse {
  subscription: {
    id: string
    dodoSubscriptionId: string
    productId: string | null
    currency: string | null
    amountMinor: number | null
    status: string
    plan: string
    currentPeriodStart: number
    currentPeriodEnd: number
    paidThrough: number | null
    graceEndsAt: number | null
    createdAt: number
  } | null
}

export const apiClient = {
  auth: {
    me: () => apiRequest<AuthMeResponse>("/api/auth/me"),
    signOut: () => apiRequest<{ ok?: boolean }>("/api/auth/signout", { method: "POST" }),
  },
  payments: {
    createCheckout: (plan: "monthly", signal?: AbortSignal) => apiRequest<CheckoutResponse>("/api/payments/create-checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan }),
      signal,
      credentials: "include",
    }),
    createPortal: (signal?: AbortSignal) => apiRequest<PortalResponse>("/api/payments/portal", {
      method: "POST",
      signal,
      credentials: "include",
    }),
    subscription: (signal?: AbortSignal) => apiRequest<SubscriptionResponse>("/api/payments/subscription", {
      signal,
      credentials: "include",
    }),
  },
  exports: {
    docx: (signal?: AbortSignal) => apiRequest<DocxExportResponse>("/api/exports/docx", {
      method: "POST",
      signal,
      credentials: "include",
    }),
  },
  usage: {
    history: <T>() => apiRequest<T>("/api/usage/history"),
  },
}
