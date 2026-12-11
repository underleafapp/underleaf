import { useEffect, useMemo, useState } from "react"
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

export function useRelativeTime(
  value: Date | number | string,
  options?: { fallback?: string; intervalMs?: number },
): string {
  const fallback = options?.fallback ?? "recently"
  const intervalMs = options?.intervalMs ?? 60_000
  const [tick, setTick] = useState(0)
  const label = useMemo(() => {
    void tick
    return formatRelativeTime(value, fallback)
  }, [value, fallback, tick])
  useEffect(() => {
    if (intervalMs <= 0) return
    const update = () => setTick((t) => t + 1)
    const id = setInterval(() => {
      if (!document.hidden) update()
    }, intervalMs)
    const onVisibility = () => {
      if (!document.hidden) update()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [intervalMs])
  return label
}
