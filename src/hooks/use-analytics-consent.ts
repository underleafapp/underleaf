import { useState, useCallback } from "react"
import { isAnalyticsOptedOut, setAnalyticsOptOut } from "@/lib/consent-manager"

let posthogPromise: Promise<typeof import("posthog-js")> | null = null

function getPosthog() {
  if (!posthogPromise) {
    posthogPromise = import("posthog-js").catch(() => {
      posthogPromise = null
      return null as unknown as typeof import("posthog-js")
    })
  }
  return posthogPromise
}

export function useAnalyticsConsent() {
  const [optedOut, setOptedOut] = useState(isAnalyticsOptedOut)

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
