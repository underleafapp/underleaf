/**
 * "Top" marketplace ranking: HN-style decaying score computed in SQL.
 *
 * score = (upvotes + usage_weight * usage_count + 1)
 *         / pow(hours_since_creation + offset, gravity)
 *
 * Hours are integer-divided so the score only changes once per hour, which
 * keeps keyset pagination stable within a browsing session (no mid-page
 * drift from second-granularity age).
 */

export const TOP_SCORE_USAGE_WEIGHT = 0.5
export const TOP_SCORE_GRAVITY = 1.2
export const TOP_SCORE_HOURS_OFFSET = 2

export function topScoreExpression(): string {
  return `(upvotes + usage_count * ${TOP_SCORE_USAGE_WEIGHT} + 1) / pow(((unixepoch() - created_at) / 3600) + ${TOP_SCORE_HOURS_OFFSET}, ${TOP_SCORE_GRAVITY})`
}

export interface MarketplaceCursor {
  id: string
  value: number | string
  /** Leading featured key used by every marketplace ordering. */
  featured?: number
}

export function decodeMarketplaceCursor(cursor: string): MarketplaceCursor | null {
  try {
    const decoded = JSON.parse(atob(cursor)) as { id?: unknown; value?: unknown; featured?: unknown }
    if (
      typeof decoded.id !== "string" ||
      (typeof decoded.value !== "number" && typeof decoded.value !== "string")
    ) {
      return null
    }
    const featured = decoded.featured
    if (featured !== undefined && (typeof featured !== "number" || !Number.isInteger(featured))) return null
    return { id: decoded.id, value: decoded.value, ...(featured === undefined ? {} : { featured }) }
  } catch {
    return null
  }
}

export function encodeMarketplaceCursor(cursor: MarketplaceCursor): string {
  return btoa(JSON.stringify(cursor))
}
