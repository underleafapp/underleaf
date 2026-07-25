const ESTIMATED_TOKENS_PER_REQUEST = 50_000

const TIER_LIMITS: Record<string, number> = {
  premium: 2_500_000,
  free: 1_000_000,
}

const PER_USER_LIMITS: Record<string, number> = {
  premium: 1_500_000,
  free: 500_000,
}

function getTodayDate(): string {
  const d = new Date()
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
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
): Promise<boolean> {
  const date = getTodayDate()
  const now = Date.now()
  const amount = estimated ?? ESTIMATED_TOKENS_PER_REQUEST
  const totalLimit = TIER_LIMITS.premium

  // 1. Reserve from total daily budget
  const totalResult = await env.DB.prepare(RESERVE_TIER)
    .bind(date, "total", amount, now, amount, now, amount, totalLimit).run()

  if (totalResult.meta.changes === 0) return false

  // 2. Reserve from shared free daily budget (if free plan)
  if (userPlan === "free") {
    const freeLimit = TIER_LIMITS.free
    const freeResult = await env.DB.prepare(RESERVE_TIER)
      .bind(date, "free", amount, now, amount, now, amount, freeLimit).run()

    if (freeResult.meta.changes === 0) {
      await env.DB.prepare(SETTLE)
        .bind(amount, 0, now, date, "total").run()
      return false
    }
  }

  // 3. Reserve from per-user daily budget
  if (userId) {
    const userTierKey = `user:${userId}`
    const userLimit = PER_USER_LIMITS[userPlan] ?? PER_USER_LIMITS.free
    const userResult = await env.DB.prepare(RESERVE_TIER)
      .bind(date, userTierKey, amount, now, amount, now, amount, userLimit).run()

    if (userResult.meta.changes === 0) {
      await env.DB.prepare(SETTLE)
        .bind(amount, 0, now, date, "total").run()
      if (userPlan === "free") {
        await env.DB.prepare(SETTLE)
          .bind(amount, 0, now, date, "free").run()
      }
      return false
    }
  }

  return true
}

export async function settleBudget(
  env: { DB: D1Database },
  userPlan: string,
  userId?: string,
  estimated?: number,
  actual?: number,
): Promise<void> {
  const date = getTodayDate()
  const now = Date.now()
  const est = estimated ?? ESTIMATED_TOKENS_PER_REQUEST
  const act = actual ?? 0

  await env.DB.prepare(SETTLE)
    .bind(est, act, now, date, "total").run()

  if (userPlan === "free") {
    await env.DB.prepare(SETTLE)
      .bind(est, act, now, date, "free").run()
  }

  if (userId) {
    const userTierKey = `user:${userId}`
    await env.DB.prepare(SETTLE)
      .bind(est, act, now, date, userTierKey).run()
  }
}

export async function getBudgetStatus(env: { DB: D1Database }, userId?: string, userPlan: string = "free") {
  const date = getTodayDate()

  const rows = await env.DB.prepare(
    "SELECT tier, used_tokens FROM token_budget WHERE date = ?",
  ).bind(date).all<{ tier: string; used_tokens: number }>()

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
  }
}
