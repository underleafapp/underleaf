/** Small, dependency-free performance instrumentation helpers.
 *
 * These helpers deliberately tolerate browsers without the Performance API and
 * never throw from a user interaction. Measurements are exposed through the
 * normal Performance Timeline so field tooling can collect them without adding
 * another analytics dependency to the application shell.
 */

export type PerformanceDetail = Record<string, string | number | boolean | null | undefined>

function canMeasure(): boolean {
  return typeof performance !== "undefined" && typeof performance.mark === "function"
}

export function markPerformance(name: string, detail?: PerformanceDetail): void {
  if (!canMeasure()) return
  try {
    performance.mark(name, detail ? { detail } : undefined)
  } catch {
    // Instrumentation must never affect the product path.
  }
}

export function measurePerformance(name: string, startMark: string, endMark?: string): number | null {
  if (!canMeasure() || typeof performance.measure !== "function") return null
  try {
    const measure = performance.measure(name, startMark, endMark)
    return Number.isFinite(measure.duration) ? measure.duration : null
  } catch {
    return null
  }
}

export function clearPerformanceMarks(...names: string[]): void {
  if (typeof performance === "undefined") return
  for (const name of names) {
    try {
      performance.clearMarks(name)
      performance.clearMeasures(name)
    } catch {
      // Ignore unsupported or already-cleared entries.
    }
  }
}

export function observeLongTasks(onLongTask: (durationMs: number) => void): () => void {
  if (typeof PerformanceObserver === "undefined") return () => {}
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        onLongTask(entry.duration)
      }
    })
    observer.observe({ type: "longtask", buffered: true })
    return () => observer.disconnect()
  } catch {
    return () => {}
  }
}

/** Observe application measures without coupling hot code paths to telemetry. */
export function observePerformanceMeasures(onMeasure: (name: string, durationMs: number) => void): () => void {
  if (typeof PerformanceObserver === "undefined") return () => {}
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name.startsWith("underleaf.")) onMeasure(entry.name, entry.duration)
      }
    })
    observer.observe({ type: "measure", buffered: true })
    return () => observer.disconnect()
  } catch {
    return () => {}
  }
}

/**
 * Send a small sampled metric using the existing vital endpoint. The payload
 * is intentionally limited to numeric duration and a coarse route bucket.
 */
export function reportPerformanceMetric(
  name: string,
  value: number,
): void {
  if (typeof navigator === "undefined" || !Number.isFinite(value)) return
  const payload = JSON.stringify({
    name,
    value: Math.round(value),
    route: routePerformanceBucket(),
  })
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/log-vitals", payload)
      return
    }
    void fetch("/api/log-vitals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    })
  } catch {
    // Field instrumentation must never affect the product path.
  }
}

export function routePerformanceBucket(pathname = typeof location !== "undefined" ? location.pathname : ""): string {
  if (/\/new|\/compose/.test(pathname)) return "editor"
  if (/\/home|\/dashboard/.test(pathname)) return "dashboard"
  return "landing"
}
