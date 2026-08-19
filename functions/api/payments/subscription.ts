import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"

interface Env {
  DB: D1Database
}

interface SubscriptionRow {
  id: string
  user_id: string
  dodo_subscription_id: string
  dodo_customer_id: string | null
  provider_product_id: string | null
  currency: string | null
  amount_minor: number | null
  status: string
  plan: string
  current_period_start: number
  current_period_end: number
  paid_through: number | null
  grace_ends_at: number | null
  created_at: number
  updated_at: number
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const sessionUser = await getSessionUser(request, env)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const userId = sessionUser.user.id

  const sub = await env.DB.prepare(
    "SELECT id, user_id, dodo_subscription_id, dodo_customer_id, provider_product_id, currency, amount_minor, status, plan, current_period_start, current_period_end, paid_through, grace_ends_at, created_at, updated_at FROM subscriptions WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1"
  ).bind(userId).first<SubscriptionRow>()

  if (!sub) {
    return new Response(JSON.stringify({ subscription: null }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  return new Response(JSON.stringify({
    subscription: {
      id: sub.id,
      dodoSubscriptionId: sub.dodo_subscription_id,
      productId: sub.provider_product_id,
      currency: sub.currency,
      amountMinor: sub.amount_minor,
      status: sub.status,
      plan: sub.plan,
      currentPeriodStart: sub.current_period_start,
      currentPeriodEnd: sub.current_period_end,
      paidThrough: sub.paid_through,
      graceEndsAt: sub.grace_ends_at,
      createdAt: sub.created_at,
    },
  }), {
    headers: { "Content-Type": "application/json", ...cors },
  })
}
