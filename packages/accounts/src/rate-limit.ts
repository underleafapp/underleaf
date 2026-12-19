import type { D1Database } from "./platform"

/**
 * A fixed-window counter in D1 (the old hosted Underleaf's `rate_limits` table). `identity` is a user id where the
 * endpoint needs sign-in, otherwise the client's address. Fails open: a database hiccup never locks people out.
 */
const UPSERT = `
  INSERT INTO rate_limits (key, count, window_start, expires_at) VALUES (?, 1, ?, ?)
  ON CONFLICT(key) DO UPDATE SET
    count = CASE WHEN window_start < ? THEN 0 ELSE count END + 1,
    window_start = CASE WHEN window_start < ? THEN ? ELSE window_start END,
    expires_at = ?
  WHERE window_start < ? OR count < ?
`

export async function isRateLimited(db: D1Database, identity: string, limit: number, periodSeconds: number, type: string, now = Date.now()): Promise<{ limited: boolean; retryAfter: number | null }> {
  const key = `ratelimit:${type}:${identity}`
  const threshold = now - periodSeconds * 1000
  const expiresAt = now + periodSeconds * 2000 + 120_000
  try {
    const result = await db.prepare(UPSERT).bind(key, now, expiresAt, threshold, threshold, now, expiresAt, threshold, limit).run()
    if ((result.meta.changes ?? 0) > 0) return { limited: false, retryAfter: null }
    const row = await db.prepare("SELECT window_start FROM rate_limits WHERE key = ?").bind(key).first<{ window_start: number }>()
    return { limited: true, retryAfter: Math.max(1, Math.ceil(((row?.window_start ?? now) + periodSeconds * 1000 - now) / 1000)) }
  } catch {
    return { limited: false, retryAfter: null }
  }
}
