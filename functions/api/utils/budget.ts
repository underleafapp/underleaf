const ESTIMATED_TOKENS_PER_REQUEST = 50_000

const TIER_LIMITS: Record<string, number> = {
  premium: 2_500_000,
  free: 500_000,
}

function getTodayDate(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function estimatedForPlan(userPlan: string): number {
  return userPlan === "premium" ? TIER_LIMITS.premium : TIER_LIMITS.free
}

const RESERVE_TOTAL = `
  INSERT INTO token_budget (date, tier, used_tokens, updated_at)
  VALUES (?, 'total', CAST(? AS INTEGER), CAST(? AS INTEGER))
  ON CONFLICT(date, tier) DO UPDATE
  SET used_tokens = used_tokens + CAST(? AS INTEGER), updated_at = CAST(? AS INTEGER)
  WHERE used_tokens + CAST(? AS INTEGER) <= CAST(? AS INTEGER)
`

const RESERVE_FREE = `
  INSERT INTO token_budget (date, tier, used_tokens, updated_at)
  VALUES (?, 'free', CAST(? AS INTEGER), CAST(? AS INTEGER))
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
  estimated?: number,
): Promise<boolean> {
  const date = getTodayDate()
  const now = Date.now()
  const amount = estimated ?? ESTIMATED_TOKENS_PER_REQUEST
  const totalLimit = TIER_LIMITS.premium

  const totalResult = await env.DB.prepare(RESERVE_TOTAL)
    .bind(date, amount, now, amount, now, amount, totalLimit).run()

  if (totalResult.meta.changes === 0) return false

  if (userPlan === "free") {
    const freeLimit = TIER_LIMITS.free
    const freeResult = await env.DB.prepare(RESERVE_FREE)
      .bind(date, amount, now, amount, now, amount, freeLimit).run()

    if (freeResult.meta.changes === 0) {
      await env.DB.prepare(SETTLE)
        .bind(amount, 0, now, date, "total").run()
      return false
    }
  }

  return true
}

export async function settleBudget(
  env: { DB: D1Database },
  userPlan: string,
  estimated: number,
  actual: number,
): Promise<void> {
  const date = getTodayDate()
  const now = Date.now()

  await env.DB.prepare(SETTLE)
    .bind(estimated, actual, now, date, "total").run()

  if (userPlan === "free") {
    await env.DB.prepare(SETTLE)
      .bind(estimated, actual, now, date, "free").run()
  }
}

export async function getBudgetStatus(env: { DB: D1Database }) {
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

  return {
    totalUsed,
    totalLimit,
    totalRemaining: Math.max(0, totalLimit - totalUsed),
    freeUsed: tierMap["free"] ?? 0,
    freeLimit: TIER_LIMITS.free,
  }
}
