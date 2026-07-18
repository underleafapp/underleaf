export async function isRateLimited(
  kv: KVNamespace,
  ip: string,
  limit: number,
  periodSeconds: number,
  type: string
): Promise<boolean> {
  const key = `ratelimit:${type}:${ip}`
  const now = Date.now()
  const windowStart = now - (periodSeconds * 1000)

  try {
    const raw = await kv.get<number[]>(key, "json")
    const timestamps = raw ? raw.filter((t) => t > windowStart) : []

    if (timestamps.length >= limit) {
      return true // Rate limited
    }

    timestamps.push(now)
    // Cloudflare KV expirationTtl must be at least 60 seconds
    const ttl = Math.max(60, periodSeconds)
    await kv.put(key, JSON.stringify(timestamps), { expirationTtl: ttl })
    return false // Not rate limited
  } catch (err) {
    console.error("Rate limiter error:", err)
    return false // Fail-open on error
  }
}
