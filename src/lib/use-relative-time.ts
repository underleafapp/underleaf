import { useEffect, useState } from "react"
import { formatDistanceToNow } from "date-fns"

export function formatRelativeTime(value: Date | number | string, fallback = "recently"): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return fallback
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
  const [label, setLabel] = useState(() => formatRelativeTime(value, fallback))
  useEffect(() => {
    const update = () => setLabel(formatRelativeTime(value, fallback))
    update()
    if (intervalMs <= 0) return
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
  }, [value, fallback, intervalMs])
  return label
}
