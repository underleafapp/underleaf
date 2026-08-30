export interface RateLimitResult {
  limited: boolean
  retryAfter: number | null
}

export interface CloudflareRateLimiter {
  limit(input: { key: string }): Promise<{ success: boolean }>
}

/** Prefer the low-latency Cloudflare binding when configured; D1 remains the
 * deterministic local/development fallback. */
export async function isRateLimitedWithBinding(
  db: D1Database,
  identity: string,
  limit: number,
  periodSeconds: number,
  type: string,
  binding?: CloudflareRateLimiter,
): Promise<RateLimitResult> {
  if (!binding) return isRateLimited(db, identity, limit, periodSeconds, type)
  try {
    const result = await binding.limit({ key: `${type}:${identity}` })
    return { limited: !result.success, retryAfter: result.success ? null : periodSeconds }
  } catch {
    return { limited: false, retryAfter: null }
  }
}

const RETRY_SQL = `
  INSERT INTO rate_limits (key, count, window_start, expires_at)
  VALUES (?, 1, ?, ?)
  ON CONFLICT(key) DO UPDATE
  SET
    count = CASE WHEN window_start < ? THEN 0 ELSE count END + 1,
    window_start = CASE WHEN window_start < ? THEN ? ELSE window_start END,
    expires_at = ?
  WHERE window_start < ? OR count < ?
`

let callsSinceCleanup = 0
let cleanupPromise: Promise<void> | null = null

/** Best-effort maintenance kept off the request critical path. */
export async function cleanupExpiredRateLimits(db: D1Database, now = Date.now()): Promise<void> {
  try {
    await db.prepare("DELETE FROM rate_limits WHERE expires_at < ?").bind(now).run()
  } catch (err) {
    console.error("[rate-limit] cleanup error:", err)
  }
}

function maybeCleanup(db: D1Database, now: number): void {
  callsSinceCleanup += 1
  if (callsSinceCleanup < 256 || cleanupPromise) return
  callsSinceCleanup = 0
  cleanupPromise = cleanupExpiredRateLimits(db, now).finally(() => {
    cleanupPromise = null
  })
}

// `identity` is the throttled subject — an authenticated user ID where the
// endpoint requires auth, otherwise the client IP.
export async function isRateLimited(
  db: D1Database,
  identity: string,
  limit: number,
  periodSeconds: number,
  type: string,
): Promise<RateLimitResult> {
  const key = `ratelimit:${type}:${identity}`
  const now = Date.now()
  const windowStartThreshold = now - (periodSeconds * 1000)
  // Auto-expire rows after 2x the period (plus 2 min buffer)
  const expiresAt = now + (periodSeconds * 1000 * 2) + 120_000
  maybeCleanup(db, now)

  try {
    const result = await db.prepare(RETRY_SQL).bind(
      key,
      now,
      expiresAt,
      windowStartThreshold,
      windowStartThreshold,
      now,
      expiresAt,
      windowStartThreshold,
      limit,
    ).run()

    if (result.meta.changes === 0) {
      // Rate limited — compute retryAfter from the window_start
      const row = await db.prepare(
        "SELECT window_start FROM rate_limits WHERE key = ?"
      ).bind(key).first<{ window_start: number }>()

      const ws = row?.window_start ?? now
      const retryAfter = Math.max(1, Math.ceil((ws + periodSeconds * 1000 - now) / 1000))
      return { limited: true, retryAfter }
    }

    return { limited: false, retryAfter: null }
  } catch (err) {
    // Fail-open on D1 errors
    console.error("[rate-limit] error:", err)
    return { limited: false, retryAfter: null }
  }
}
