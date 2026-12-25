import { formatDistanceToNow } from "date-fns"

export function formatRelativeTime(value: Date | number | string, fallback = "recently"): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return fallback
  // "less than a minute ago" is too long for a card's one line.
  if (Math.abs(Date.now() - date.getTime()) < 60_000) return "just now"
  try {
    return formatDistanceToNow(date, { addSuffix: true })
  } catch {
    return fallback
  }
}
