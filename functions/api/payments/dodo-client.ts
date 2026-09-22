import { verifyWebhook } from "./webhook-verification"
import { z } from "zod"

export const DODO_LIVE_API = "https://live.dodopayments.com"
export const DODO_TEST_API = "https://test.dodopayments.com"

export type DodoMode = "live" | "test"

export interface DodoConfig {
  apiKey: string
  mode: DodoMode
  baseUrl: string
}

export interface DodoEnvironment {
  DODO_API_KEY?: string
  DODO_ENVIRONMENT?: string
}

export interface DodoCheckoutRequest {
  product_cart: Array<{ product_id: string; quantity: number }>
  customer: { customer_id?: string; email?: string; name?: string }
  adaptive_currency_fees_inclusive: boolean
  mandate_min_amount_inr_paise: number
  minimal_address: boolean
  return_url: string
  cancel_url: string
  subscription_data?: { trial_period_days: number }
  metadata: { user_id: string }
}

export interface DodoCheckoutResponse {
  checkout_url?: string
  session_id: string
}

export interface DodoCustomerListResponse {
  items?: Array<{ customer_id: string }>
}

export interface DodoPortalResponse {
  link?: string
}

export const dodoCheckoutResponseSchema = z.object({
  checkout_url: z.string().optional(),
  session_id: z.string().min(1),
}).passthrough()

export const dodoCustomerListResponseSchema = z.object({
  items: z.array(z.object({ customer_id: z.string().min(1) }).passthrough()).optional(),
}).passthrough()

export const dodoPortalResponseSchema = z.object({
  link: z.string().optional(),
}).passthrough()

export interface DodoWebhookHeaders {
  id: string | null
  timestamp: string | null
  signature: string | null
}

/** Keep provider environment compatibility in one place. */
export function normalizeDodoMode(environment?: string): DodoMode {
  return environment === "test" || environment === "test_mode" ? "test" : "live"
}

export function createDodoConfig(environment: DodoEnvironment): DodoConfig | null {
  if (!environment.DODO_API_KEY) return null
  const mode = normalizeDodoMode(environment.DODO_ENVIRONMENT)
  return {
    apiKey: environment.DODO_API_KEY,
    mode,
    baseUrl: mode === "test" ? DODO_TEST_API : DODO_LIVE_API,
  }
}

export class DodoClient {
  private readonly fetcher: typeof fetch

  constructor(
    private readonly config: DodoConfig,
    fetcher: typeof fetch = (...args) => fetch(...args),
  ) {
    this.fetcher = fetcher
  }

  private request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set("Authorization", `Bearer ${this.config.apiKey}`)
    return this.fetcher(`${this.config.baseUrl}${path}`, { ...init, headers })
  }

  createCheckout(body: DodoCheckoutRequest): Promise<Response> {
    return this.request("/checkouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  listCustomersByEmail(email: string): Promise<Response> {
    return this.request(`/customers?email=${encodeURIComponent(email)}&limit=1`)
  }

  createPortalSession(customerId: string, returnUrl: string): Promise<Response> {
    return this.request(
      `/customers/${customerId}/customer-portal/session?return_url=${encodeURIComponent(returnUrl)}`,
      { method: "POST" },
    )
  }

  cancelSubscription(subscriptionId: string): Promise<Response> {
    return this.request(`/subscriptions/${subscriptionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "cancelled" }),
    })
  }

  verifyWebhook(
    rawBody: string,
    headers: DodoWebhookHeaders,
    secret: string,
  ): Promise<boolean> {
    return verifyWebhook(rawBody, headers.id, headers.timestamp, headers.signature, secret)
  }
}

export function createDodoClient(environment: DodoEnvironment, fetcher?: typeof fetch): DodoClient | null {
  const config = createDodoConfig(environment)
  return config ? new DodoClient(config, fetcher) : null
}

export async function readDodoJson<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const value: unknown = await response.json()
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new Error("Dodo returned an invalid response")
  return parsed.data
}
