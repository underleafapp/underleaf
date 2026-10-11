import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"
import { AppError } from "@underleaf/contracts/errors"
import {
  apiAckSchema,
  apiProblemSchema,
  authMeResponseSchema,
  checkoutResponseSchema,
  docxExportResponseSchema,
  marketplaceListResponseSchema,
  marketplacePublishResponseSchema,
  marketplaceTemplateResponseSchema,
  marketplaceUpvoteResponseSchema,
  portalResponseSchema,
  sessionListResponseSchema,
  subscriptionResponseSchema,
  usageHistoryResponseSchema,
} from "@/contracts/api"
import type {
  AuthMeResponse,
  CheckoutResponse,
  DocxExportResponse,
  MarketplaceListResponse,
  MarketplacePublishResponse,
  MarketplaceTemplateResponse,
  MarketplaceUpvoteResponse,
  PortalResponse,
  SessionListItem as ApiSessionListItem,
  UsageHistoryResponse,
} from "@/contracts/api"

export type ApiProblem = {
  error?: string
  code?: string
  details?: unknown
}

/** HTTP failures are application errors with transport metadata attached. */
export class ApiError extends AppError<string> {
  declare readonly code: string
  declare readonly status: number
  readonly traceId?: string
  readonly details?: unknown

  constructor(message: string, status: number, problem: ApiProblem = {}, traceId?: string, cause?: unknown) {
    const normalizedStatus = Number.isFinite(status) ? status : 0
    const code = problem.code ?? (status === 0 ? "NETWORK_ERROR" : "API_REQUEST_FAILED")
    super(code, message, {
      cause,
      status: normalizedStatus,
      retryable: normalizedStatus === 0 || normalizedStatus === 408 || normalizedStatus === 429 || normalizedStatus >= 500,
    })
    this.name = "ApiError"
    this.status = normalizedStatus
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
  /** Keep same-origin browser requests relative for page telemetry and legacy callers. */
  relative?: boolean
  /** Let fire-and-forget telemetry preserve the native network error. */
  wrapNetworkErrors?: boolean
  timeoutMs?: number
  responseType?: "json" | "blob" | "arrayBuffer"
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
    if (typeof candidate.json !== "function") return undefined
    try {
      return await candidate.json()
    } catch {
      return undefined
    }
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

function resolveUrl(path: string, relative: boolean): string {
  if (relative && !isDesktop() && path.startsWith("/")) return path
  return getApiUrl(path)
}

/**
 * Typed API transport used by migrated frontend domains. It owns URL joining,
 * cookie credentials, abort propagation, trace extraction, and stable problem
 * decoding while leaving domain response validation to each client method.
 */
export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  if (options.timeoutMs === undefined) return performApiRequest<T>(path, options)
  if (options.signal?.aborted) throw new DOMException("Request aborted", "AbortError")
  const controller = new AbortController()
  let rejectAbort: (reason: unknown) => void = () => undefined
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject })
  const onAbort = () => {
    rejectAbort(new DOMException("Request aborted", "AbortError"))
    controller.abort(options.signal?.reason)
  }
  options.signal?.addEventListener("abort", onAbort, { once: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      performApiRequest<T>(path, { ...options, signal: controller.signal }),
      aborted,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new ApiError("Request timed out", 408, { code: "REQUEST_TIMEOUT" }))
          controller.abort()
        }, options.timeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    options.signal?.removeEventListener("abort", onAbort)
  }
}

async function performApiRequest<T>(path: string, options: ApiRequestOptions): Promise<T> {
  const { fetchImpl = fetch, skipBody = false, relative = false, wrapNetworkErrors = true, timeoutMs: _timeoutMs, responseType = "json", ...requestOptions } = options
  let response: Response
  try {
    response = await fetchImpl(resolveUrl(path, relative), {
      ...requestOptions,
      credentials: options.credentials ?? defaultCredentials(),
    })
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof DOMException && error.name === "AbortError") throw error
    if (!wrapNetworkErrors) throw error
    throw new ApiError(error instanceof Error ? error.message : String(error), 0, { code: "NETWORK_ERROR" }, undefined, error)
  }
  const body = response.ok && responseType === "arrayBuffer" ? await response.arrayBuffer() : response.ok && responseType === "blob" ? await response.blob() : skipBody && response.ok ? undefined : await decodeBody(response)
  const traceId = response.headers?.get("x-trace-id") ?? undefined
  if (!response.ok) {
    const problemResult = apiProblemSchema.safeParse(body)
    const problem = problemResult.success ? problemResult.data : {}
    const responseStatus = Number.isFinite(response.status) ? response.status : 0
    const message = typeof problem.error === "string" ? problem.error : `Request failed (${responseStatus})`
    throw new ApiError(message, response.status, problem, traceId)
  }
  return body as T
}

export type {
  AuthMeResponse,
  CheckoutResponse,
  DocxExportResponse,
  PortalResponse,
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

export interface MarketplaceListQuery {
  category?: string
  sort?: "top" | "upvotes" | "newest" | "name" | "usage"
  search?: string
  cursor?: string
  limit?: number
}

/** Parse a successful endpoint response at the transport boundary. */
export async function apiRequestParsed<T>(
  path: string,
  schema: { safeParse(value: unknown): { success: boolean; data?: unknown; error?: unknown } },
  options: ApiRequestOptions = {},
): Promise<T> {
  const body = await apiRequest<unknown>(path, options)
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new ApiError("Malformed API response", 502, {
      code: "MALFORMED_RESPONSE",
      details: parsed.error,
    })
  }
  return parsed.data as T
}

/** Shared JSON POST used by telemetry when sendBeacon is unavailable. */
export function apiJson(path: string, payload: unknown, options: Pick<ApiRequestOptions, "fetchImpl" | "signal" | "keepalive"> = {}): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch
  const init: RequestInit = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    credentials: defaultCredentials(),
  }
  if (options.keepalive !== undefined) init.keepalive = options.keepalive
  if (options.signal) init.signal = options.signal
  return fetchImpl(resolveUrl(path, true), init).then((response) => {
    if (response.ok === false) throw new ApiError(`Request failed (${response.status})`, response.status)
  })
}

/** Send a small page-lifecycle payload without opening a fetch request. */
export function apiBeacon(path: string, payload: unknown): boolean {
  if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") return false
  try {
    return navigator.sendBeacon(resolveUrl(path, true), JSON.stringify(payload))
  } catch {
    return false
  }
}

export const apiClient = {
  auth: {
    me: () => apiRequestParsed<AuthMeResponse>("/api/auth/me", authMeResponseSchema),
    signOut: () => apiRequestParsed("/api/auth/signout", apiAckSchema, { method: "POST" }),
    deleteAccount: () => apiRequestParsed("/api/auth/delete-account", apiAckSchema, { method: "POST", relative: true }),
    completeOnboarding: () => apiRequestParsed("/api/auth/onboarding-complete", apiAckSchema, { method: "POST" }),
  },
  payments: {
    createCheckout: (plan: "monthly", signal?: AbortSignal) => apiRequestParsed<CheckoutResponse>("/api/payments/create-checkout", checkoutResponseSchema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan }),
      signal,
      credentials: "include",
    }),
    createPortal: (signal?: AbortSignal) => apiRequestParsed<PortalResponse>("/api/payments/portal", portalResponseSchema, {
      method: "POST",
      signal,
      credentials: "include",
    }),
    subscription: (signal?: AbortSignal) => apiRequestParsed<SubscriptionResponse>("/api/payments/subscription", subscriptionResponseSchema, {
      signal,
      credentials: "include",
    }),
  },
  exports: {
    docx: (signal?: AbortSignal) => apiRequestParsed<DocxExportResponse>("/api/exports/docx", docxExportResponseSchema, {
      method: "POST",
      signal,
      credentials: "include",
    }),
  },
  usage: {
    history: () => apiRequestParsed<UsageHistoryResponse>("/api/usage/history", usageHistoryResponseSchema, { wrapNetworkErrors: false }),
  },
  sessions: {
    list: (draftId?: string, signal?: AbortSignal) => {
      const params = new URLSearchParams()
      if (draftId) params.set("draftId", draftId)
      params.set("limit", "500")
      return apiRequestParsed<ApiSessionListItem[]>(`/api/sessions?${params.toString()}`, sessionListResponseSchema, signal ? { signal } : {})
    },
  },
  templates: {
    marketplace: {
      list: (query: MarketplaceListQuery = {}, options?: ApiRequestOptions) => {
        const params = new URLSearchParams()
        if (query.category) params.set("category", query.category)
        if (query.sort) params.set("sort", query.sort)
        if (query.search) params.set("search", query.search)
        if (query.cursor) params.set("cursor", query.cursor)
        if (query.limit) params.set("limit", String(query.limit))
        const path = params.size > 0 ? `/api/templates/marketplace?${params.toString()}` : "/api/templates/marketplace"
        return apiRequestParsed<MarketplaceListResponse>(path, marketplaceListResponseSchema, options)
      },
      get: (id: string, options?: ApiRequestOptions) => apiRequestParsed<MarketplaceTemplateResponse>(`/api/templates/marketplace/${encodeURIComponent(id)}`, marketplaceTemplateResponseSchema, options),
      publish: (payload: unknown, options?: ApiRequestOptions) => apiRequestParsed<MarketplacePublishResponse>("/api/templates/marketplace", marketplacePublishResponseSchema, {
        ...options,
        method: "POST",
        headers: { "Content-Type": "application/json", ...options?.headers },
        body: JSON.stringify(payload),
      }),
      remove: (id: string, options?: ApiRequestOptions) => apiRequestParsed<unknown>(`/api/templates/marketplace/${encodeURIComponent(id)}`, apiAckSchema, { method: "DELETE", ...options }),
      upvote: (id: string, options?: ApiRequestOptions) => apiRequestParsed<MarketplaceUpvoteResponse>(`/api/templates/marketplace/${encodeURIComponent(id)}/upvote`, marketplaceUpvoteResponseSchema, { method: "POST", ...options }),
    },
  },
}
