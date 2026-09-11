import { getSessionUser, expiredCookie } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import { json, getCorsHeaders } from "../utils/cors"
import type { ApiEnv, OptionalPaymentsEnv } from "../types/environment"

type Env = ApiEnv & OptionalPaymentsEnv

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context
  const origin = request.headers.get("Origin")
  const cors = getCorsHeaders(origin)

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 1, 60, "delete-account")
  if (limited) {
    return json({ error: "Too many attempts" }, 429, cors)
  }

  const result = await getSessionUser(request, env)
  if (!result) {
    return json({ error: "Authentication required" }, 401, cors)
  }

  const user = result.user
  const now = Date.now()

  const current = await env.DB.prepare(
    "SELECT id, deleted_at FROM users WHERE id = ?"
  ).bind(user.id).first<{ id: string; deleted_at: number | null }>()

  if (!current || current.deleted_at != null) {
    return json({ error: "Account already deactivated" }, 409, cors)
  }

  // Cancel any active, trialing, or on_hold subscription in Dodo Payments
  // to avoid orphaned recurring charges for deleted accounts.
  const activeSub = await env.DB.prepare(
    "SELECT id, dodo_subscription_id, status FROM subscriptions WHERE user_id = ? AND status IN ('active', 'on_hold', 'trialing') AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1"
  ).bind(user.id).first<{ id: string; dodo_subscription_id: string; status: string }>()

  if (activeSub?.dodo_subscription_id) {
    // Do not locally mark an account cancelled while a provider subscription
    // can still renew. This can happen during a deployment configuration
    // incident, and previously left the customer unable to manage an
    // orphaned charge from the deleted account.
    if (!env.DODO_API_KEY) {
      return json({ error: "Payment service is unavailable. Please try again after cancelling your subscription." }, 503, cors)
    }

    // `test_mode` was used by the original delete endpoint while checkout and
    // portal used `test`. Accept both during the deployment-config migration.
    const isTestMode = env.DODO_ENVIRONMENT === "test" || env.DODO_ENVIRONMENT === "test_mode"
    const baseUrl = isTestMode
      ? "https://test.dodopayments.com"
      : "https://live.dodopayments.com"

    try {
      const dodoRes = await fetch(`${baseUrl}/subscriptions/${activeSub.dodo_subscription_id}`, {
        method: "PATCH",
        headers: {
          "Authorization": `Bearer ${env.DODO_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: "cancelled" }),
      })

      if (!dodoRes.ok && dodoRes.status !== 404) {
        const errText = await dodoRes.text().catch(() => "")
        console.error(`[delete-account] Failed to cancel Dodo subscription ${activeSub.dodo_subscription_id}: ${dodoRes.status} ${errText}`)
        return json({ error: "Failed to cancel active subscription with payment provider. Please try again or cancel before deleting account." }, 502, cors)
      }
    } catch (err) {
      console.error("[delete-account] Error contacting Dodo to cancel subscription:", err)
      return json({ error: "Network error while cancelling active subscription with payment provider." }, 502, cors)
    }
  }

  const stmts = [
    env.DB.prepare("UPDATE users SET deleted_at = ?, updated_at = ? WHERE id = ?").bind(now, now, user.id),
    env.DB.prepare("UPDATE sessions SET deleted_at = ? WHERE user_id = ? AND deleted_at IS NULL").bind(now, user.id),
  ]

  if (activeSub) {
    stmts.push(
      env.DB.prepare("UPDATE subscriptions SET status = 'cancelled', updated_at = ? WHERE id = ?").bind(now, activeSub.id)
    )
  }

  if (typeof env.DB.batch === "function") {
    await env.DB.batch(stmts)
  } else {
    for (const stmt of stmts) {
      await stmt.run()
    }
  }

  return json({ ok: true }, 200, {
    ...cors,
    "Set-Cookie": expiredCookie,
  })
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  const origin = context?.request?.headers?.get("Origin")
  return new Response(null, {
    headers: getCorsHeaders(origin),
  })
}
