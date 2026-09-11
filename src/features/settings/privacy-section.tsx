import { Link } from "@tanstack/react-router"
import { useAnalyticsConsent } from "@/hooks/use-analytics-consent"
import { CardGroup, SettingRow, Switch } from "./settings-primitives"

export function PrivacySection() {
  const { analyticsOptedOut, setAnalyticsOptOut } = useAnalyticsConsent()

  return (
    <div className="space-y-4">
      <CardGroup title="Data & Sync">
        <SettingRow id="s-page-analytics" label="Share anonymous usage data" description="Help us improve Underleaf with usage analytics"
          control={<Switch checked={!analyticsOptedOut} onChange={() => setAnalyticsOptOut(!analyticsOptedOut)} />}
        />
      </CardGroup>
      <div className="text-xs text-muted-foreground/60 px-1">
        <Link to="/privacy" className="text-primary hover:underline">Read our privacy policy</Link>{" "}
        for details on how your data is handled.
      </div>
    </div>
  )
}


