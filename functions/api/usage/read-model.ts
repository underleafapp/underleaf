import { getBudgetStatus } from "../utils/budget"

export type UsageBudget = Awaited<ReturnType<typeof getBudgetStatus>>

export interface UsageHistoryRow {
  date: string
  tier: string
  used_tokens: number
}

export interface DailyUsagePoint {
  date: string
  total: number
  free: number
  user: number
}

export interface SubscriptionEntitlement {
  status: string
  accessUntil: number
  entitled: boolean
}

/** Converts the storage-shaped subscription row into provider-neutral access state. */
export function buildSubscriptionEntitlement(
  subscription: Pick<UsageSubscriptionRow, "status" | "paid_through" | "current_period_end" | "grace_ends_at">,
  nowSeconds: number,
): SubscriptionEntitlement {
  const accessUntil = Math.max(
    subscription.paid_through ?? 0,
    subscription.current_period_end ?? 0,
    subscription.grace_ends_at ?? 0,
  )
  return {
    status: subscription.status,
    accessUntil,
    entitled: ["active", "on_hold", "past_due"].includes(subscription.status) && accessUntil > nowSeconds,
  }
}

interface UsageSubscriptionRow {
  status: string
  paid_through: number | null
  current_period_end: number | null
  grace_ends_at: number | null
}

/** Purely maps storage rows to the stable daily history contract. */
export function buildDailyUsageHistory(rows: readonly UsageHistoryRow[], userId: string): DailyUsagePoint[] {
  const historyMap = new Map<string, Record<string, number>>()
  for (const row of rows) {
    // Weekly rows are represented by today's budget, not by the daily chart.
    if (row.date.includes("-W")) continue
    let entry = historyMap.get(row.date)
    if (!entry) {
      entry = {}
      historyMap.set(row.date, entry)
    }
    entry[row.tier] = row.used_tokens
  }

  return Array.from(historyMap.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, tiers]) => ({
      date,
      total: tiers.total ?? 0,
      free: tiers.free ?? 0,
      user: tiers[`user:${userId}`] ?? 0,
    }))
}

/**
 * Shared server read model for usage consumers. Provider-specific billing
 * fields stay behind the payments boundary; callers receive plan plus budget.
 */
export interface EntitlementUsageReadModel {
  plan: string
  entitled: boolean
  today: UsageBudget
}

export async function readEntitlementUsage(
  env: { DB: D1Database },
  userId: string,
  plan: string,
): Promise<EntitlementUsageReadModel> {
  return {
    plan,
    entitled: plan === "premium",
    today: await getBudgetStatus(env, userId, plan),
  }
}
