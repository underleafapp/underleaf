import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"
import { routePerformanceBucket } from "@/lib/performance"

export type VitalName = "CLS" | "FCP" | "FID" | "INP" | "LCP" | "TTFB"

interface VitalReport {
  name: VitalName
  value: number
  rating: "good" | "needs-improvement" | "poor"
  delta?: number
  id?: string
}

function ratingFor(name: VitalName, value: number): VitalReport["rating"] {
  switch (name) {
    case "CLS":
      return value <= 0.1 ? "good" : value <= 0.25 ? "needs-improvement" : "poor"
    case "FCP":
    case "LCP":
      return value <= 2500 ? "good" : value <= 4000 ? "needs-improvement" : "poor"
    case "FID":
      return value <= 100 ? "good" : value <= 300 ? "needs-improvement" : "poor"
    case "INP":
      return value <= 200 ? "good" : value <= 500 ? "needs-improvement" : "poor"
    case "TTFB":
      return value <= 800 ? "good" : value <= 1800 ? "needs-improvement" : "poor"
  }
}

function sendVital(report: VitalReport) {
  const payload = {
    name: report.name,
    value: report.value,
    rating: report.rating,
    delta: report.delta,
    id: report.id,
    route: routePerformanceBucket(),
    url: window.location.href,
    userAgent: navigator.userAgent,
  }

  if (navigator.sendBeacon) {
    navigator.sendBeacon("/api/log-vitals", JSON.stringify(payload))
  } else {
    fetch("/api/log-vitals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch((err) => {
      logger.warn("[web-vitals] fetch beacon failed", { error: err instanceof Error ? err.message : String(err) })
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "webVitalsFetch" })
    })
  }
}

export async function reportWebVitals() {
  try {
    const { onCLS, onFCP, onFID, onINP, onLCP, onTTFB } = await import("web-vitals")

    const report = (name: VitalName) => (metric: { value: number; delta?: number; id?: string }) => {
      sendVital({
        name,
        value: metric.value,
        rating: ratingFor(name, metric.value),
        delta: metric.delta,
        id: metric.id,
      })
    }

    onCLS(report("CLS"))
    onFCP(report("FCP"))
    onFID(report("FID"))
    onINP(report("INP"))
    onLCP(report("LCP"))
    onTTFB(report("TTFB"))
  } catch (e) {
    logger.warn("Failed to load web-vitals", { error: e instanceof Error ? e.message : String(e) })
    captureSentryException(e instanceof Error ? e : new Error(String(e)), { context: "webVitalsLoad" })
  }
}
