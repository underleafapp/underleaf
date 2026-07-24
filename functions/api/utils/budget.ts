const TIER_LIMITS: Record<string, number> = {
  premium: 2_500_000,
  free: 500_000,
}
const SAFETY_FACTOR = 0.8

function getTodayDate(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export interface BudgetCheckResult {
  allowed: boolean
  remaining: number
}

export async function checkBudget(
  env: { DB: D1Database },
  userPlan: string,
): Promise<BudgetCheckResult> {
  const date = getTodayDate()

  // Total used across all tiers
  const totalRow = await env.DB.prepare(
    "SELECT COALESCE(SUM(used_tokens), 0) as total FROM token_budget WHERE date = ?",
  ).bind(date).first<{ total: number }>()
  const totalUsed = totalRow?.total ?? 0
  const totalLimit = Math.floor(TIER_LIMITS.premium * SAFETY_FACTOR)
  const totalRemaining = totalLimit - totalUsed

  if (totalRemaining <= 0) return { allowed: false, remaining: 0 }

  if (userPlan === "free") {
    const freeRow = await env.DB.prepare(
      "SELECT used_tokens FROM token_budget WHERE date = ? AND tier = 'free'",
    ).bind(date).first<{ used_tokens: number }>()
    const freeUsed = freeRow?.used_tokens ?? 0
    const freeLimit = Math.floor(TIER_LIMITS.free * SAFETY_FACTOR)
    const freeRemaining = freeLimit - freeUsed

    if (freeRemaining <= 0) return { allowed: false, remaining: totalRemaining }
    return { allowed: true, remaining: Math.min(totalRemaining, freeRemaining) }
  }

  return { allowed: true, remaining: totalRemaining }
}

export async function deductTokens(
  env: { DB: D1Database },
  tokens: number,
  tier: "premium" | "free",
): Promise<void> {
  const date = getTodayDate()
  const now = Date.now()

  await env.DB.prepare(`
    INSERT INTO token_budget (date, tier, used_tokens, updated_at)
    VALUES (?, 'total', ?, ?)
    ON CONFLICT(date, tier) DO UPDATE
    SET used_tokens = used_tokens + ?, updated_at = ?
  `).bind(date, tokens, now, tokens, now).run()

  if (tier === "free") {
    await env.DB.prepare(`
      INSERT INTO token_budget (date, tier, used_tokens, updated_at)
      VALUES (?, 'free', ?, ?)
      ON CONFLICT(date, tier) DO UPDATE
      SET used_tokens = used_tokens + ?, updated_at = ?
    `).bind(date, tokens, now, tokens, now).run()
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
  const totalLimit = Math.floor(TIER_LIMITS.premium * SAFETY_FACTOR)

  return {
    totalUsed,
    totalLimit,
    totalRemaining: Math.max(0, totalLimit - totalUsed),
    freeUsed: tierMap["free"] ?? 0,
    freeLimit: Math.floor(TIER_LIMITS.free * SAFETY_FACTOR),
  }
}
