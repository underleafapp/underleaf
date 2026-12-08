import { useState, useCallback, useEffect } from "react"
import { isAnalyticsOptedOut, setAnalyticsOptOut } from "@/lib/consent-manager"

type PostHogModule = typeof import("posthog-js")
let posthogPromise: Promise<PostHogModule | null> | null = null

function getPosthog(): Promise<PostHogModule | null> {
  if (!posthogPromise) {
    posthogPromise = import("posthog-js").catch(() => {
      posthogPromise = null
      return null
    })
  }
  return posthogPromise
}

export function useAnalyticsConsent() {
  const [optedOut, setOptedOut] = useState(isAnalyticsOptedOut)

  useEffect(() => {
    const sync = () => setOptedOut(isAnalyticsOptedOut())
    window.addEventListener("underleaf:analytics-consent", sync)
    return () => window.removeEventListener("underleaf:analytics-consent", sync)
  }, [])

  const toggleOptOut = useCallback((value: boolean) => {
    setAnalyticsOptOut(value)
    setOptedOut(value)
    getPosthog().then((posthog) => {
      if (!posthog) return
      if (value) {
        posthog.default.opt_out_capturing()
      } else {
        posthog.default.opt_in_capturing()
      }
    })
  }, [])

  return { analyticsOptedOut: optedOut, setAnalyticsOptOut: toggleOptOut }
}
