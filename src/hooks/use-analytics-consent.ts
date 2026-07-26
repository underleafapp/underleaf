import { useState, useCallback } from "react"
import { isAnalyticsOptedOut, setAnalyticsOptOut } from "@/lib/consent-manager"

export function useAnalyticsConsent() {
  const [optedOut, setOptedOut] = useState(isAnalyticsOptedOut)

  const toggleOptOut = useCallback((value: boolean) => {
    setAnalyticsOptOut(value)
    setOptedOut(value)
    if (value) {
      import("posthog-js").then(({ default: posthog }) => {
        posthog.opt_out_capturing()
      })
    } else {
      import("posthog-js").then(({ default: posthog }) => {
        posthog.opt_in_capturing()
      })
    }
  }, [])

  return { analyticsOptedOut: optedOut, setAnalyticsOptOut: toggleOptOut }
}
