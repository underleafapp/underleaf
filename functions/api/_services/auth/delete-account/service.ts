import { getSessionUser, expiredCookie, type User } from "../../../utils/auth"
import { isRateLimited } from "../../../utils/rate-limit"
import { json, getCorsHeaders } from "../../../utils/response"
import type { ApiEnv, OptionalPaymentsEnv } from "../../../types/environment"
import { createDodoClient } from "../../../payments/dodo-client"

type Env = ApiEnv & OptionalPaymentsEnv

/** Deactivate an account after cancelling any renewable provider subscription. */
export async function handleDeleteAccount(
  request: Request,
  env: Env,
  sessionUser: { user: User } | null,
): Promise<Response> {
  const origin = request.headers.get("Origin")
  const cors = getCorsHeaders(origin)

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 1, 60, "delete-account")
  if (limited) {
    return json({ error: "Too many attempts" }, 429, cors)
  }

  if (!sessionUser) {
    return json({ error: "Authentication required" }, 401, cors)
  }

  const user = sessionUser.user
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

    const dodo = createDodoClient(env)
    if (!dodo) {
      return json({ error: "Payment service is unavailable. Please try again after cancelling your subscription." }, 503, cors)
    }

    try {
      const dodoRes = await dodo.cancelSubscription(activeSub.dodo_subscription_id)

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
    env.DB.prepare("UPDATE agent_grants SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(now, user.id),
    // Sharing ends with the account: its memberships and its documents' members.
    env.DB.prepare("DELETE FROM document_members WHERE user_id = ? OR draft_id IN (SELECT id FROM drafts WHERE user_id = ?)").bind(user.id, user.id),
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

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env)
  return handleDeleteAccount(context.request, context.env, sessionUser)
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  const origin = context?.request?.headers?.get("Origin")
  return new Response(null, {
    headers: getCorsHeaders(origin),
  })
}
