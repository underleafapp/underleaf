import { useId } from "react"
import { Switch } from "@/components/ui/switch"
import { useAnalyticsConsent } from "@/hooks/use-analytics-consent"
import { isLocalMode } from "@/lib/product-mode"

/** Opt-out switch embedded on the Privacy Policy page for website visitors. */
export function AnalyticsPreference() {
  const switchId = useId()
  const { analyticsOptedOut, setAnalyticsOptOut } = useAnalyticsConsent()

  if (isLocalMode()) {
    return (
      <p>
        In the desktop app, manage anonymous usage and crash analytics anytime in <strong>Settings → General → Usage analytics</strong>, via <code>underleaf telemetry off</code>, or by setting <code>DO_NOT_TRACK=1</code>.
      </p>
    )
  }

  return (
    <div className="not-prose my-4 flex items-center justify-between gap-4 rounded-xl border border-border bg-card/60 px-4 py-3">
      <div className="min-w-0">
        <label htmlFor={switchId} className="block text-sm font-medium text-foreground">
          Anonymous website analytics &amp; error reports
        </label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {analyticsOptedOut ? "Off in this browser. Nothing is sent to PostHog or Sentry." : "On in this browser (no session replay, no personal profiles)."}
        </p>
      </div>
      <Switch
        id={switchId}
        checked={!analyticsOptedOut}
        onCheckedChange={(enabled) => setAnalyticsOptOut(!enabled)}
      />
    </div>
  )
}
