const ESTIMATED_TOKENS_PER_REQUEST = 50_000

const TIER_LIMITS: Record<string, number> = {
  premium: 2_500_000,
  free: 2_500_000,
}

const PER_USER_LIMITS: Record<string, number> = {
  premium: 5_000_000,
  free: 300_000,
}

// Premium also has a hard daily cap on top of the weekly budget
const PREMIUM_DAILY_LIMIT = 900_000

// Free users also have a weekly per-user cap on top of their daily budget
const FREE_WEEKLY_LIMIT = 2_500_000

export type BudgetFailure = "total" | "free" | "user" | "user-weekly"

export interface BudgetReservation {
  totalReserved: boolean
  freeReserved: boolean
  userReserved: boolean
  premiumDailyReserved: boolean
  freeWeeklyReserved: boolean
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
  let premiumDailyReserved = false
  let freeWeeklyReserved = false

  // 2. Reserve from shared free daily budget (if free plan)
  if (userPlan === "free") {
    const freeLimit = TIER_LIMITS.free
    const freeResult = await env.DB.prepare(RESERVE_TIER)
      .bind(date, "free", amount, now, amount, now, amount, freeLimit).run()

    freeReserved = freeResult.meta.changes > 0
  }

  // 3. Reserve from per-user budgets (weekly for premium, daily otherwise)
  if (userId) {
    const userTierKey = `user:${userId}`
    const userLimit = PER_USER_LIMITS[userPlan] ?? PER_USER_LIMITS.free
    const userResult = await env.DB.prepare(RESERVE_TIER)
      .bind(userDate, userTierKey, amount, now, amount, now, amount, userLimit).run()

    userReserved = userResult.meta.changes > 0

    // 3b. Premium users also have a daily cap on top of the weekly budget
    if (userPlan === "premium") {
      const dailyResult = await env.DB.prepare(RESERVE_TIER)
        .bind(date, userTierKey, amount, now, amount, now, amount, PREMIUM_DAILY_LIMIT).run()

      premiumDailyReserved = dailyResult.meta.changes > 0
    }

    // 3c. Free users also have a weekly cap on top of the daily budget
    if (userPlan === "free") {
      const weeklyResult = await env.DB.prepare(RESERVE_TIER)
        .bind(getWeekKey(), userTierKey, amount, now, amount, now, amount, FREE_WEEKLY_LIMIT).run()

      freeWeeklyReserved = weeklyResult.meta.changes > 0
    }
  }

  return {
    totalReserved,
    freeReserved,
    userReserved,
    premiumDailyReserved,
    freeWeeklyReserved,
    failure: userId && userPlan === "free" && !freeWeeklyReserved ? "user-weekly"
      : userId && (!userReserved || (userPlan === "premium" && !premiumDailyReserved)) ? "user"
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
  if (reservation.premiumDailyReserved && userId) {
    releases.push(env.DB.prepare(SETTLE).bind(amount, 0, now, date, `user:${userId}`).run())
  }
  if (reservation.freeWeeklyReserved && userId && userPlan === "free") {
    releases.push(env.DB.prepare(SETTLE).bind(amount, 0, now, getWeekKey(), `user:${userId}`).run())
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
    // Premium settles both the weekly and the daily per-user row
    if (userPlan === "premium") {
      await env.DB.prepare(SETTLE)
        .bind(est, act, now, date, userTierKey).run()
    }
    // Free settles both the daily and the weekly per-user row
    if (userPlan === "free") {
      await env.DB.prepare(SETTLE)
        .bind(est, act, now, getWeekKey(), userTierKey).run()
    }
  }
}

export function getBudgetRetryAfter(userPlan?: string, weekly?: boolean): number {
  const now = new Date()
  if (weekly || userPlan === "premium") {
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
  const weekKey = getWeekKey()
  const dates = [date]
  if (userDate !== date && !dates.includes(userDate)) dates.push(userDate)
  if (weekKey !== date && !dates.includes(weekKey)) dates.push(weekKey)
  const placeholders = dates.map(() => "?").join(", ")

  const rows = await env.DB.prepare(
    `SELECT date, tier, used_tokens FROM token_budget WHERE date IN (${placeholders})`,
  ).bind(...dates).all<{ date: string; tier: string; used_tokens: number }>()

  const dayMap: Record<string, number> = {}
  const userPeriodMap: Record<string, number> = {}
  const weekMap: Record<string, number> = {}
  for (const row of rows.results) {
    if (row.date === date) dayMap[row.tier] = row.used_tokens
    if (row.date === userDate) userPeriodMap[row.tier] = row.used_tokens
    if (row.date === weekKey) weekMap[row.tier] = row.used_tokens
  }

  const totalUsed = dayMap["total"] ?? 0
  const totalLimit = TIER_LIMITS.premium
  const userUsed = userId ? (userPeriodMap[`user:${userId}`] ?? 0) : 0
  const userLimit = PER_USER_LIMITS[userPlan] ?? PER_USER_LIMITS.free
  const premiumDailyUsed = userPlan === "premium" ? (dayMap[`user:${userId}`] ?? 0) : undefined
  const freeWeeklyUsed = userPlan === "free" && userId ? (weekMap[`user:${userId}`] ?? 0) : undefined

  return {
    totalUsed,
    totalLimit,
    totalRemaining: Math.max(0, totalLimit - totalUsed),
    freeUsed: dayMap["free"] ?? 0,
    freeRemaining: Math.max(0, TIER_LIMITS.free - (dayMap["free"] ?? 0)),
    freeLimit: TIER_LIMITS.free,
    userUsed,
    userLimit,
    userRemaining: Math.max(0, userLimit - userUsed),
    ...(freeWeeklyUsed !== undefined ? {
      userWeeklyUsed: freeWeeklyUsed,
      userWeeklyLimit: FREE_WEEKLY_LIMIT,
      userWeeklyRemaining: Math.max(0, FREE_WEEKLY_LIMIT - freeWeeklyUsed),
    } : {}),
    ...(premiumDailyUsed !== undefined ? {
      userDailyUsed: premiumDailyUsed,
      userDailyLimit: PREMIUM_DAILY_LIMIT,
      userDailyRemaining: Math.max(0, PREMIUM_DAILY_LIMIT - premiumDailyUsed),
    } : {}),
    period: userPlan === "premium" ? "week" : "day",
    periodKey: userDate,
  }
}
