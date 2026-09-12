import { getSessionUser, type User } from "../utils/auth"
import { getCorsHeaders } from "../utils/response"
import type { ApiEnv } from "../types/environment"
import { buildSubscriptionEntitlement } from "../usage/read-model"

type Env = ApiEnv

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

/**
 * Subscription read model shared by the native Hono route and the direct
 * Pages export used by endpoint contract tests.
 */
export async function handleSubscription(
  request: Request,
  env: Env,
  sessionUser: { user: User } | null,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, no-store, no-cache, must-revalidate",
        ...cors,
      },
    })
  }

  const userId = sessionUser.user.id

  const sub = await env.DB.prepare(
    `SELECT id, user_id, dodo_subscription_id, dodo_customer_id, provider_product_id, currency, amount_minor, status, plan, current_period_start, current_period_end, paid_through, grace_ends_at, created_at, updated_at
     FROM subscriptions
     WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY CASE WHEN status = 'active' THEN 0 WHEN status = 'past_due' OR status = 'on_hold' THEN 1 ELSE 2 END, created_at DESC
     LIMIT 1`
  ).bind(userId).first<SubscriptionRow>().catch(() => null)

  if (!sub) {
    return new Response(JSON.stringify({ subscription: null }), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, no-store, no-cache, must-revalidate",
        ...cors,
      },
    })
  }

  // Lazy entitlement reconciliation: demote user if period has lapsed, or heal if active
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)
  const accessUntil = buildSubscriptionEntitlement(sub, nowSeconds).accessUntil

  if ((sub.status === "cancelled" || sub.status === "expired" || sub.status === "failed") && accessUntil <= nowSeconds) {
    if (sessionUser.user.plan === "premium") {
      await env.DB.prepare("UPDATE users SET plan = 'free', updated_at = ? WHERE id = ?").bind(now, userId).run().catch(() => null)
    }
  } else if (sub.status === "active" && accessUntil > nowSeconds) {
    if (sessionUser.user.plan !== "premium") {
      await env.DB.prepare("UPDATE users SET plan = 'premium', updated_at = ? WHERE id = ?").bind(now, userId).run().catch(() => null)
    }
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
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store, no-cache, must-revalidate",
      ...cors,
    },
  })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context
  const sessionUser = await getSessionUser(request, env)
  return handleSubscription(request, env, sessionUser)
}
