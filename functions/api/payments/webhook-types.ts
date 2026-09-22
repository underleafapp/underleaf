import type { ApiEnv, WebhookEnv } from "../types/environment"

export type Env = ApiEnv & WebhookEnv

export interface WebhookPayload {
  business_id?: string
  type: string
  timestamp?: string
  /** Set by the verified webhook adapter; absent in direct unit calls. */
  webhook_id?: string
  data: {
    subscription_id?: string
    product_id?: string
    customer_id?: string
    customer?: {
      customer_id?: string
      email?: string
      name?: string
      metadata?: Record<string, string | number | boolean>
    }
    status?: string
    currency?: string
    metadata?: Record<string, string | number | boolean>
    previous_billing_date?: string
    next_billing_date?: string
    recurring_pre_tax_amount?: number
    payment_id?: string
    total_amount?: number
    settlement_amount?: number
    settlement_currency?: string
    payment_method?: string
    payment_method_type?: string
    [key: string]: unknown
  }
}
