import type { Env, WebhookPayload } from "./webhook-types"

export interface SubscriptionState {
  user_id: string
  paid_through: number | null
  current_period_end: number | null
  grace_ends_at: number | null
  last_event_at: number | null
  last_event_id: string | null
}

/** D1 transaction boundary used by webhook lifecycle mutations. */
export async function runBatch(db: D1Database, statements: D1PreparedStatement[]): Promise<D1Result[]> {
  if (typeof db.batch === "function") return db.batch(statements)
  const results: D1Result[] = []
  for (const statement of statements) results.push(await statement.run())
  return results
}

export async function findSubscription(env: Env, dodoSubId: string): Promise<SubscriptionState | null> {
  return env.DB.prepare(
    "SELECT user_id, paid_through, current_period_end, grace_ends_at, last_event_at, last_event_id FROM subscriptions WHERE dodo_subscription_id = ? AND deleted_at IS NULL",
  ).bind(dodoSubId).first<SubscriptionState>().catch(() => null)
}

export async function setUserPlan(env: Env, userId: string, plan: "free" | "premium", now: number): Promise<void> {
  await env.DB.prepare(
    "UPDATE users SET plan = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
  ).bind(plan, now, userId).run()
}

/** Resolve a webhook to a local account without exposing provider fields upstream. */
export async function resolveUserId(env: Env, event: WebhookPayload): Promise<string | null> {
  const data = event.data ?? {}
  if (data.metadata?.user_id) return String(data.metadata.user_id)
  if (data.customer?.metadata?.user_id) return String(data.customer.metadata.user_id)

  const customerId = data.customer?.customer_id
    ?? (typeof data.customer_id === "string" ? data.customer_id : undefined)
  if (customerId) {
    const user = await env.DB.prepare(
      "SELECT id FROM users WHERE dodo_customer_id = ? AND deleted_at IS NULL",
    ).bind(customerId).first<{ id: string }>().catch(() => null)
    if (user) return user.id
  }

  const email = data.customer?.email
  if (email && email.trim()) {
    const user = await env.DB.prepare(
      "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND deleted_at IS NULL",
    ).bind(email.trim()).first<{ id: string }>().catch(() => null)
    if (user) return user.id
  }
  return null
}
