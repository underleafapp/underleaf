import { SpinnerGapIcon } from "@phosphor-icons/react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { useUsageHistory } from "@/hooks/use-usage-history"
import { CardGroup } from "./settings-primitives"

function fmt(n: number) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M"
  if (n >= 1_000) return (n / 1_000).toFixed(n >= 10_000 ? 0 : 1) + "K"
  return String(n)
}

export function dayLabel(date: string): string {
  const weekMatch = date.match(/^(\d{4})-W(\d+)$/)
  if (weekMatch) return `W${weekMatch[2]}`
  const d = new Date(date + "T00:00:00Z")
  if (Number.isNaN(d.getTime())) return date
  return d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })
}

export function AiUsageSection() {
  const { data, isLoading, isError } = useUsageHistory()

  if (isLoading) {
    return (
      <div className="space-y-4">
        <CardGroup title="AI Provider Keys">
          <div className="flex items-center justify-center py-8">
            <SpinnerGapIcon className="size-5 animate-spin text-muted-foreground" />
          </div>
        </CardGroup>
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="space-y-4">
        <CardGroup title="AI Usage">
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <p className="text-sm text-muted-foreground">Failed to load usage data.</p>
          </div>
        </CardGroup>
      </div>
    )
  }

  const { history, today } = data
  const hasData = history.some((d) => d.user > 0)

  return (
    <div className="space-y-4">
      <CardGroup title="AI Usage">
        {hasData ? (
          <div
            className="h-48"
            role="img"
            aria-label="Your AI usage over the last 7 days"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={history.slice(-7)}
                margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
                accessibilityLayer
              >
                <CartesianGrid
                  stroke="var(--border)"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={(value) => dayLabel(String(value))}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickFormatter={(value) => fmt(Number(value))}
                  tickCount={4}
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.35 }}
                  labelFormatter={(value) => dayLabel(String(value))}
                  formatter={(value) => [Number(value).toLocaleString(), "Your usage"]}
                  contentStyle={{
                    backgroundColor: "var(--popover)",
                    borderColor: "var(--border)",
                    borderRadius: "var(--radius)",
                    color: "var(--popover-foreground)",
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey="user"
                  name="Your usage"
                  fill="var(--primary)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-6 text-center">
            <p className="text-sm text-muted-foreground">No usage data yet.</p>
            <p className="text-xs text-muted-foreground/50 mt-1">Start using the AI agent to see usage.</p>
          </div>
        )}
      </CardGroup>

      <div className="text-xs text-muted-foreground px-1">
        <p>{today.period === "week" ? "This week" : "Today"}: <span className="text-foreground font-medium">{fmt(today.userUsed)}</span> of {fmt(today.userLimit)} (<span className="text-foreground font-medium">{fmt(today.userRemaining)}</span> remaining)</p>
        {today.userDailyLimit !== undefined && (
          <p>Today: <span className="text-foreground font-medium">{fmt(today.userDailyUsed ?? 0)}</span> of {fmt(today.userDailyLimit)} (<span className="text-foreground font-medium">{fmt(today.userDailyRemaining ?? 0)}</span> remaining)</p>
        )}
        {today.userWeeklyLimit !== undefined && (
          <p>This week: <span className="text-foreground font-medium">{fmt(today.userWeeklyUsed ?? 0)}</span> of {fmt(today.userWeeklyLimit)} (<span className="text-foreground font-medium">{fmt(today.userWeeklyRemaining ?? 0)}</span> remaining)</p>
        )}
      </div>
    </div>
  )
}


