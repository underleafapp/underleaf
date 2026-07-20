export interface RateLimitResult {
  limited: boolean
  retryAfter: number | null
}

export async function isRateLimited(
  kv: KVNamespace,
  ip: string,
  limit: number,
  periodSeconds: number,
  type: string
): Promise<RateLimitResult> {
  const key = `ratelimit:${type}:${ip}`
  const now = Date.now()
  const windowStart = now - (periodSeconds * 1000)

  try {
    const raw = await kv.get<number[]>(key, "json")
    const timestamps = raw ? raw.filter((t) => t > windowStart) : []

    if (timestamps.length >= limit) {
      // Oldest timestamp leaves the window in retryAfter seconds
      const oldest = timestamps[0]
      const retryAfter = Math.max(1, Math.ceil((oldest + periodSeconds * 1000 - now) / 1000))
      return { limited: true, retryAfter }
    }

    timestamps.push(now)
    // Cloudflare KV expirationTtl must be at least 60 seconds.
    // This ensures keys auto-expire shortly after the sliding window passes —
    // no stale rate-limit keys accumulate in KV (Q10).
    const ttl = Math.max(60, periodSeconds)
    await kv.put(key, JSON.stringify(timestamps), { expirationTtl: ttl })
    return { limited: false, retryAfter: null }
  } catch (err) {
    // Fail-open on KV errors — the race condition between read and write
    // is an accepted limitation (may allow 1-2 extra requests under concurrent load).
    console.error("[rate-limit] error:", err)
    return { limited: false, retryAfter: null }
  }
}
