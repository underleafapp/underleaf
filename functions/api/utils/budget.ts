const ESTIMATED_TOKENS_PER_REQUEST = 50_000

const TIER_LIMITS: Record<string, number> = {
  premium: 2_500_000,
  free: 2_500_000,
}

const PER_USER_LIMITS: Record<string, number> = {
  premium: 5_000_000,
  free: 300_000,
}

export type BudgetFailure = "total" | "free" | "user"

export interface BudgetReservation {
  totalReserved: boolean
  freeReserved: boolean
  userReserved: boolean
  failure?: BudgetFailure
}

function getTodayDate(): string {
  const d = new Date()
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
}

// ISO-8601 week key (e.g. "2026-W31") — premium per-user budgets roll over weekly
export function getWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const dayNum = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - dayNum + 3)
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3)
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 24 * 3600 * 1000))
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`
}

// Premium per-user budgets are weekly; the shared total pool and free tier stay daily
function getUserPeriodKey(userPlan: string): string {
  return userPlan === "premium" ? getWeekKey() : getTodayDate()
}

const RESERVE_TIER = `
  INSERT INTO token_budget (date, tier, used_tokens, updated_at)
  VALUES (?, ?, CAST(? AS INTEGER), CAST(? AS INTEGER))
  ON CONFLICT(date, tier) DO UPDATE
  SET used_tokens = used_tokens + CAST(? AS INTEGER), updated_at = CAST(? AS INTEGER)
  WHERE used_tokens + CAST(? AS INTEGER) <= CAST(? AS INTEGER)
`

const SETTLE = `
  UPDATE token_budget
  SET used_tokens = MAX(0, used_tokens - CAST(? AS INTEGER) + CAST(? AS INTEGER)),
      updated_at = CAST(? AS INTEGER)
  WHERE date = ? AND tier = ?
`

export async function reserveBudget(
  env: { DB: D1Database },
  userPlan: string,
  userId?: string,
  estimated?: number,
): Promise<BudgetReservation> {
  const date = getTodayDate()
  const userDate = getUserPeriodKey(userPlan)
  const now = Date.now()
  const amount = estimated ?? ESTIMATED_TOKENS_PER_REQUEST
  const totalLimit = TIER_LIMITS.premium

  // Reserve every applicable tier so premium users can fall back to the
  // paid model when only the promotional total pool is exhausted.
  const totalResult = await env.DB.prepare(RESERVE_TIER)
    .bind(date, "total", amount, now, amount, now, amount, totalLimit).run()
  const totalReserved = totalResult.meta.changes > 0
  let freeReserved = false
  let userReserved = false

  // 2. Reserve from shared free daily budget (if free plan)
  if (userPlan === "free") {
    const freeLimit = TIER_LIMITS.free
    const freeResult = await env.DB.prepare(RESERVE_TIER)
      .bind(date, "free", amount, now, amount, now, amount, freeLimit).run()

    freeReserved = freeResult.meta.changes > 0
  }

  // 3. Reserve from per-user budget (weekly for premium, daily otherwise)
  if (userId) {
    const userTierKey = `user:${userId}`
    const userLimit = PER_USER_LIMITS[userPlan] ?? PER_USER_LIMITS.free
    const userResult = await env.DB.prepare(RESERVE_TIER)
      .bind(userDate, userTierKey, amount, now, amount, now, amount, userLimit).run()

    userReserved = userResult.meta.changes > 0
  }

  return {
    totalReserved,
    freeReserved,
    userReserved,
    failure: userId && !userReserved ? "user"
      : userPlan === "free" && !freeReserved ? "free"
        : !totalReserved ? "total" : undefined,
  }
}

export async function releaseBudget(
  env: { DB: D1Database },
  reservation: BudgetReservation,
  userPlan: string,
  userId?: string,
  estimated?: number,
): Promise<void> {
  const date = getTodayDate()
  const userDate = getUserPeriodKey(userPlan)
  const now = Date.now()
  const amount = estimated ?? ESTIMATED_TOKENS_PER_REQUEST
  const releases: Promise<unknown>[] = []

  if (reservation.totalReserved) {
    releases.push(env.DB.prepare(SETTLE).bind(amount, 0, now, date, "total").run())
  }
  if (reservation.freeReserved && userPlan === "free") {
    releases.push(env.DB.prepare(SETTLE).bind(amount, 0, now, date, "free").run())
  }
  if (reservation.userReserved && userId) {
    releases.push(env.DB.prepare(SETTLE).bind(amount, 0, now, userDate, `user:${userId}`).run())
  }
  await Promise.all(releases)
}

export async function settleBudget(
  env: { DB: D1Database },
  userPlan: string,
  userId?: string,
  estimated?: number,
  actual?: number,
  options?: { skipTotal?: boolean },
): Promise<void> {
  const date = getTodayDate()
  const userDate = getUserPeriodKey(userPlan)
  const now = Date.now()
  const est = estimated ?? ESTIMATED_TOKENS_PER_REQUEST
  const act = actual ?? 0

  if (!options?.skipTotal) {
    await env.DB.prepare(SETTLE)
      .bind(est, act, now, date, "total").run()
  }

  if (userPlan === "free") {
    await env.DB.prepare(SETTLE)
      .bind(est, act, now, date, "free").run()
  }

  if (userId) {
    const userTierKey = `user:${userId}`
    await env.DB.prepare(SETTLE)
      .bind(est, act, now, userDate, userTierKey).run()
  }
}

export function getBudgetRetryAfter(userPlan?: string): number {
  const now = new Date()
  if (userPlan === "premium") {
    // Premium budgets reset at the start of the next week (Monday 00:00 UTC)
    const daysUntilMonday = (8 - now.getUTCDay()) % 7 || 7
    const nextMonday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilMonday)
    return Math.max(1, Math.ceil((nextMonday - now.getTime()) / 1000))
  }
  const nextDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  return Math.max(1, Math.ceil((nextDay - now.getTime()) / 1000))
}

export async function getBudgetStatus(env: { DB: D1Database }, userId?: string, userPlan: string = "free") {
  const date = getTodayDate()
  const userDate = getUserPeriodKey(userPlan)

  const rows = await env.DB.prepare(
    "SELECT tier, used_tokens FROM token_budget WHERE date IN (?, ?)",
  ).bind(date, userDate).all<{ tier: string; used_tokens: number }>()

  const tierMap: Record<string, number> = {}
  for (const row of rows.results) {
    tierMap[row.tier] = row.used_tokens
  }

  const totalUsed = tierMap["total"] ?? 0
  const totalLimit = TIER_LIMITS.premium
  const userUsed = userId ? (tierMap[`user:${userId}`] ?? 0) : 0
  const userLimit = PER_USER_LIMITS[userPlan] ?? PER_USER_LIMITS.free

  return {
    totalUsed,
    totalLimit,
    totalRemaining: Math.max(0, totalLimit - totalUsed),
    freeUsed: tierMap["free"] ?? 0,
    freeRemaining: Math.max(0, TIER_LIMITS.free - (tierMap["free"] ?? 0)),
    freeLimit: TIER_LIMITS.free,
    userUsed,
    userLimit,
    userRemaining: Math.max(0, userLimit - userUsed),
    period: userPlan === "premium" ? "week" : "day",
    periodKey: userDate,
  }
}
