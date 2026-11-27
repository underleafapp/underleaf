/** Small, dependency-free performance instrumentation helpers.
 *
 * These helpers deliberately tolerate browsers without the Performance API and
 * never throw from a user interaction. Measurements are exposed through the
 * normal Performance Timeline so field tooling can collect them without adding
 * another analytics dependency to the application shell.
 */

export type PerformanceDetail = Record<string, string | number | boolean | null | undefined>

/**
 * Performance spans for the live PDF preview. The sequence only disambiguates
 * overlapping editor revisions; it is never sent as telemetry. Keeping the
 * measure names stable lets the existing field observer aggregate them while
 * the mark names stay unique enough for concurrent/stale previews.
 */
export interface PreviewPerformanceTrace {
  readonly scheduledMark: string
  readonly startMark: string
  readonly artifactMark: string
  readonly pdfMark: string
  readonly paintMark: string
  pdfUrl?: string
  cancelled?: boolean
  completed?: boolean
}

const PREVIEW_METRICS = {
  debounce: "underleaf.preview-debounce",
  artifact: "underleaf.preview-artifact",
  compile: "underleaf.preview-compile",
  pdfLoad: "underleaf.preview-pdf-load",
  total: "underleaf.preview-total",
} as const

export const PREVIEW_PERFORMANCE_METRICS = PREVIEW_METRICS

export function createPreviewPerformance(sequence: number): PreviewPerformanceTrace {
  const prefix = `underleaf.preview.${sequence}`
  const trace: PreviewPerformanceTrace = {
    scheduledMark: `${prefix}.scheduled`,
    startMark: `${prefix}.start`,
    artifactMark: `${prefix}.artifact`,
    pdfMark: `${prefix}.pdf`,
    paintMark: `${prefix}.paint`,
  }
  markPerformance(trace.scheduledMark)
  return trace
}

export function startPreviewPerformance(trace: PreviewPerformanceTrace): number | null {
  if (trace.cancelled || trace.completed) return null
  markPerformance(trace.startMark)
  return measurePerformance(PREVIEW_METRICS.debounce, trace.scheduledMark, trace.startMark)
}

export function markPreviewArtifactReady(trace: PreviewPerformanceTrace): number | null {
  if (trace.cancelled || trace.completed) return null
  markPerformance(trace.artifactMark)
  return measurePerformance(PREVIEW_METRICS.artifact, trace.startMark, trace.artifactMark)
}

export function markPreviewPdfReady(trace: PreviewPerformanceTrace): number | null {
  if (trace.cancelled || trace.completed) return null
  markPerformance(trace.pdfMark)
  return measurePerformance(PREVIEW_METRICS.compile, trace.artifactMark, trace.pdfMark)
}

export function finishPreviewPerformance(trace: PreviewPerformanceTrace): void {
  if (trace.cancelled || trace.completed) return
  trace.completed = true
  markPerformance(trace.paintMark)
  measurePerformance(PREVIEW_METRICS.pdfLoad, trace.pdfMark, trace.paintMark)
  measurePerformance(PREVIEW_METRICS.total, trace.scheduledMark, trace.paintMark)
}

export function clearPreviewPerformance(trace: PreviewPerformanceTrace): void {
  trace.cancelled = true
  clearPerformanceMarks(trace.scheduledMark, trace.startMark, trace.artifactMark, trace.pdfMark, trace.paintMark)
}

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
        if (!entry.name.startsWith("underleaf.")) continue
        try {
          onMeasure(entry.name, entry.duration)
        } finally {
          // The field observer has consumed this entry. Preview revisions can
          // be frequent, so retaining every stable measure would grow the
          // Performance Timeline for the lifetime of a long editing session.
          if (entry.name.startsWith("underleaf.preview-")) {
            try { performance.clearMeasures(entry.name) } catch { /* unsupported */ }
          }
        }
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
  if (/\/new/.test(pathname)) return "editor"
  if (/\/home|\/dashboard/.test(pathname)) return "dashboard"
  return "landing"
}
