import { createFileRoute, Link } from "@tanstack/react-router"
import { useState } from "react"
import { motion } from "motion/react"
import {
  SunIcon,
  MoonIcon,
  MonitorIcon,
  SignOutIcon,

  TrashIcon,
  SpinnerGapIcon,
  ArrowLeftIcon,
  ShieldIcon,
  CreditCardIcon,

  UserCircleIcon,
  RobotIcon,
  CheckIcon,
} from "@phosphor-icons/react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { useUsageHistory } from "@/hooks/use-usage-history"
import { useSubscription } from "@/hooks/use-subscription"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { useBreakpoint } from "@/lib/use-media-query"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/lib/theme-provider"

import { useAnalyticsConsent } from "@/hooks/use-analytics-consent"
import { createCheckoutSession, createPortalSession } from "@/lib/payments"
import { isDesktop } from "@/lib/desktop-env"
import { openExternal } from "@/lib/desktop-bridge"
import { getApiUrl } from "@/lib/api-url"
import { Analytics } from "@/lib/analytics"
import { captureSentryException } from "@/lib/sentry"
import { toast } from "sonner"

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
})

const SECTIONS = [
  { id: "account", label: "Account", icon: UserCircleIcon },
  { id: "privacy", label: "Privacy", icon: ShieldIcon },
  { id: "ai-usage", label: "AI & Usage", icon: RobotIcon },
  { id: "billing", label: "Billing", icon: CreditCardIcon },
] as const

type SectionId = (typeof SECTIONS)[number]["id"]

function CardGroup({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-neutral-100/70 dark:bg-neutral-800/40">
      {title && (
        <div className="px-4 pt-3 pb-1">
          <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">{title}</p>
        </div>
      )}
      <div className="px-4 pt-1 pb-3 space-y-3">{children}</div>
    </div>
  )
}

function SettingRow({
  label,
  description,
  control,
  id,
}: {
  label: string
  description?: string
  control: React.ReactNode
  id?: string
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col gap-0.5 min-w-0">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        {description && (
          <span className="text-[11px] text-muted-foreground/70">{description}</span>
        )}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  )
}

function Switch({
  id,
  checked,
  onChange,
}: {
  id?: string
  checked: boolean
  onChange: () => void
}) {
  return (
    <button type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
        checked ? "bg-foreground/80 dark:bg-foreground/70" : "bg-neutral-200 dark:bg-neutral-700"
      )}
    >
      <span
        className={cn(
          "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
          checked ? "translate-x-4" : "translate-x-0"
        )}
      />
    </button>
  )
}

function AccountSection() {
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const [showDelete, setShowDelete] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [loading, setLoading] = useState<string | null>(null)

  if (!user) return null

  const isPremium = user.plan === "premium"

  const handleUpgrade = async (plan: "monthly") => {
    setLoading(plan)
    try {
      const url = await createCheckoutSession(plan)
      if (isDesktop()) {
        await openExternal(url)
        setLoading(null)
      } else {
        window.location.href = url
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "settingsAccountUpgrade" })
      setLoading(null)
    }
  }

  const handlePortal = async () => {
    setLoading("portal")
    try {
      const url = await createPortalSession()
      if (isDesktop()) {
        await openExternal(url)
        setLoading(null)
      } else {
        window.location.href = url
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open subscription management")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "settingsAccountPortal" })
      setLoading(null)
    }
  }

  const handleDeleteAccount = async () => {
    setDeleting(true)
    try {
      const deleteUrl = isDesktop() ? getApiUrl("/api/auth/delete-account") : "/api/auth/delete-account"
      const res = await fetch(deleteUrl, {
        method: "POST",
        credentials: isDesktop() ? "include" : "same-origin",
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }))
        toast.error(data.error ?? "Failed to deactivate account")
        setDeleting(false)
        return
      }
      toast.success("Account deactivated. You can reactivate it by signing in again.")
      await signOut()
      window.location.reload()
    } catch (err) {
      toast.error("Failed to deactivate account")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "settingsDeleteAccount" })
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-4">
      <CardGroup>
        <div className="flex items-center gap-4 py-2">
          <Avatar size="lg" className="shrink-0">
            {user.avatar_url ? (
              <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
            ) : (
              <AvatarFallback className="text-lg">{(user.name ?? user.email).charAt(0).toUpperCase()}</AvatarFallback>
            )}
          </Avatar>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-semibold text-base truncate">{user.name ?? "User"}</span>
            <span className="text-sm text-muted-foreground truncate">{user.email}</span>
            <span className="text-xs">
              {isPremium ? (
                <span className="text-amber-500 font-medium">Premium</span>
              ) : (
                <span className="text-muted-foreground capitalize">Plan: {user.plan}</span>
              )}
            </span>
          </div>
        </div>
      </CardGroup>

      <CardGroup title="Preferences">
        <SettingRow
          label="Theme"
          control={
            <div className="flex gap-1 bg-muted dark:bg-neutral-800/60 p-0.5 rounded-full">
              {([
                { value: "light" as const, icon: SunIcon },
                { value: "dark" as const, icon: MoonIcon },
                { value: "system" as const, icon: MonitorIcon },
              ]).map(({ value, icon: Icon }) => (
                <button type="button"
                  key={value}
                  onClick={() => {
                    setTheme(value)
                    Analytics.themeChanged(value)
                  }}
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded-full transition-all",
                    theme === value
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  title={value}
                >
                  <Icon className="size-4" />
                </button>
              ))}
            </div>
          }
        />
      </CardGroup>

      <CardGroup title="Account">
        {isPremium ? (
          <SettingRow
            label="Subscription"
            description="Manage your Premium plan"
            control={
              <Button variant="secondary" className="text-xs rounded-full" onClick={handlePortal} disabled={loading === "portal"}>
                Manage
              </Button>
            }
          />
        ) : (
          <SettingRow
            label="Upgrade"
            description="Start a 7-day free trial of Premium"
            control={
              <Button size="sm" className="text-xs gap-1.5" onClick={() => handleUpgrade("monthly")} disabled={loading !== null}>
                {loading === "monthly" && <SpinnerGapIcon className="size-3.5 animate-spin" />}
                Start free trial
              </Button>
            }
          />
        )}
      </CardGroup>

      <CardGroup title="Session">
        <SettingRow
          label="Sign out"
          description="Sign out of your account"
          control={
            <Button variant="secondary" className="text-xs gap-1.5 rounded-full" onClick={async () => { await signOut(); window.location.reload() }}>
              <SignOutIcon className="size-3.5" />
              Sign out
            </Button>
          }
        />
      </CardGroup>

      <CardGroup title="Danger Zone">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5 min-w-0">
            <Label className="text-sm font-medium text-destructive">Delete Account</Label>
            <span className="text-[11px] text-muted-foreground/70">Deactivate your account and all associated data</span>
          </div>
          <Button variant="destructive" className="text-xs gap-1.5 shrink-0 rounded-full" onClick={() => { setShowDelete(true); setDeleteConfirm("") }}>
            <TrashIcon className="size-3.5" />
            Delete
          </Button>
        </div>
      </CardGroup>

      {showDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-sm">
          <div className="bg-background rounded-xl border shadow-lg max-w-md w-full mx-4 p-6 space-y-4">
            <div>
              <h3 className="font-semibold text-destructive text-lg">Delete Account</h3>
              <p className="text-sm text-muted-foreground mt-1">
                This will deactivate your account. Your drafts and data will be preserved.
                You can reactivate your account at any time by signing in again.
                {isPremium && " If you have an active subscription, please cancel it through the billing portal first."}
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              Type <span className="font-semibold text-foreground">DELETE</span> to confirm:
            </p>
            <Input value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} placeholder="DELETE" disabled={deleting} autoComplete="off" />
            <div className="flex gap-3 justify-end">
              <Button variant="secondary" className="rounded-full" onClick={() => setShowDelete(false)} disabled={deleting}>Cancel</Button>
              <Button variant="destructive" className="rounded-full" onClick={handleDeleteAccount} disabled={deleteConfirm !== "DELETE" || deleting}>
                {deleting ? <SpinnerGapIcon className="size-4 animate-spin" /> : "Delete Account"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function PrivacySection() {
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

function AiUsageSection() {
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

function BillingSection() {
  const { user } = useAuth()
  const { data: subData } = useSubscription()
  const [loading, setLoading] = useState<string | null>(null)

  if (!user) return null

  const isPremium = user.plan === "premium"
  const sub = subData?.subscription

  const handleUpgrade = async (plan: "monthly") => {
    setLoading(plan)
    try {
      const url = await createCheckoutSession(plan)
      if (isDesktop()) {
        await openExternal(url)
        setLoading(null)
      } else {
        window.location.href = url
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      setLoading(null)
    }
  }

  const handlePortal = async () => {
    setLoading("portal")
    try {
      const url = await createPortalSession()
      if (isDesktop()) {
        await openExternal(url)
        setLoading(null)
      } else {
        window.location.href = url
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open subscription management")
      setLoading(null)
    }
  }

  const statusBadge = (status: string) => {
    const styles: Record<string, string> = {
      active: "bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400",
      trialing: "bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400",
      on_hold: "bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400",
      past_due: "bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400",
      cancelled: "bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400",
      failed: "bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400",
      expired: "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400",
    }
    const label = status === "past_due" ? "Past due" : status === "on_hold" ? "On hold" : status
    return (
      <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${styles[status] ?? "bg-muted text-muted-foreground"}`}>
        {label}
      </span>
    )
  }

  return (
    <div className="space-y-4">
      <CardGroup title="Current Plan">
        <div className="py-2">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold text-base capitalize">{isPremium ? "Premium" : user.plan}</p>
              <p className="text-sm text-muted-foreground">
                {isPremium ? "You have access to all Premium features" : "You are on the free plan"}
              </p>
            </div>
            {isPremium && sub ? statusBadge(sub.status) : isPremium ? (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400">Premium</span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground">Free</span>
            )}
          </div>
          {sub && (
            <div className="mt-3 text-xs text-muted-foreground space-y-0.5">
              <p>Next billing: {new Date(sub.currentPeriodEnd * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p>
            </div>
          )}
        </div>
      </CardGroup>

      {isPremium ? (
        <CardGroup title="Subscription">
          <div className="space-y-3">
            <SettingRow label="Status"
              control={sub ? statusBadge(sub.status) : <SpinnerGapIcon className="size-4 animate-spin text-muted-foreground" />}
            />
            {sub && (
              <SettingRow label="Current period"
                description={`${new Date(sub.currentPeriodStart * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${new Date(sub.currentPeriodEnd * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`}
                control={
                  <Button variant="secondary" className="text-xs gap-1.5 rounded-full" onClick={handlePortal} disabled={loading === "portal"}>
                    {loading === "portal" ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <CreditCardIcon className="size-3.5" />}
                    Manage
                  </Button>
                }
              />
            )}
          </div>
        </CardGroup>
      ) : (
        <CardGroup title="Upgrade">
          <div className="space-y-3 py-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-border/40 p-3 space-y-2">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Free</p>
                <p className="text-2xl font-semibold">$0<span className="text-xs font-normal text-muted-foreground">/mo</span></p>
                <ul className="text-xs text-muted-foreground space-y-1">
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Core PDF editor</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Cloud drafts</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Basic templates</li>
                </ul>
                <Button variant="secondary" className="w-full text-xs rounded-full" disabled>Current plan</Button>
              </div>
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/40 bg-amber-50/50 dark:bg-amber-900/10 p-3 space-y-2">
                <p className="text-xs font-medium text-amber-600 dark:text-amber-400 uppercase tracking-wider">Premium</p>
                <p className="text-2xl font-semibold">$5<span className="text-xs font-normal text-muted-foreground">/mo</span></p>
                <ul className="text-xs text-muted-foreground space-y-1">
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Everything in Free</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Advanced reasoning model</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Higher AI Agent limits</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Unlimited images & blocks</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Higher DOCX limits</li>
                </ul>
                <p className="text-[11px] text-muted-foreground/70">Charged in your local currency when supported.</p>
                <Button size="sm" className="w-full text-xs gap-1.5" onClick={() => handleUpgrade("monthly")} disabled={loading !== null}>
                  {loading === "monthly" && <SpinnerGapIcon className="size-3.5 animate-spin" />}
                  Start free trial
                </Button>
              </div>
            </div>
            <p className="text-xs text-center text-muted-foreground/60">
              <span className="underline underline-offset-2 cursor-pointer hover:text-foreground transition-colors" onClick={() => toast("Ultra is coming soon with maximum AI limits and more.")}>
                Ultra tier
              </span> coming soon with maximum AI limits.
            </p>
          </div>
        </CardGroup>
      )}

      {isPremium && (
        <CardGroup title="Payment Method">
          <div className="flex items-center gap-3 py-1">
            <CreditCardIcon className="size-8 text-muted-foreground/20 shrink-0" />
            <div>
              <p className="text-sm text-foreground">Managed through Dodo Payments</p>
              <p className="text-xs text-muted-foreground/70">View or update your payment method in the customer portal</p>
            </div>
          </div>
        </CardGroup>
      )}
    </div>
  )
}

function SectionNav({
  activeSection,
  onSectionChange,
  onClose,
}: {
  activeSection: SectionId
  onSectionChange: (s: SectionId) => void
  onClose?: () => void
}) {
  return (
    <nav className="space-y-0.5">
      {SECTIONS.map(({ id, label, icon: Icon }) => (
        <button type="button"
          key={id}
          onClick={() => { onSectionChange(id); onClose?.() }}
          className={cn(
            "flex w-full items-center gap-2.5 px-3 py-2 rounded-xl transition-colors cursor-pointer text-left text-sm",
            activeSection === id
              ? "bg-neutral-200/60 dark:bg-neutral-800/70 text-foreground font-medium"
              : "text-muted-foreground hover:text-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
          )}
        >
          <Icon className="size-4 shrink-0" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}

function SettingsSidebar({
  activeSection,
  onSectionChange,
}: {
  activeSection: SectionId
  onSectionChange: (section: SectionId) => void
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-13 shrink-0 items-center px-3 mac:pl-[76px]">
        <Link
          to="/home"
          aria-label="Back to documents"
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-neutral-200/50 hover:text-foreground dark:hover:bg-neutral-800/60"
        >
          <ArrowLeftIcon className="size-4" />
          <span>Back</span>
        </Link>
      </div>

      <div className="mx-3 border-t border-border/40" />

      <div className="px-3 pt-4">
        <p className="px-1 pb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">Settings</p>
        <SectionNav activeSection={activeSection} onSectionChange={onSectionChange} />
      </div>
    </div>
  )
}

function SectionContent({ activeSection }: { activeSection: SectionId }) {
  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <motion.div key={activeSection} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }} className="max-w-xl mx-auto">
        {activeSection === "account" && <AccountSection />}
        {activeSection === "privacy" && <PrivacySection />}
        {activeSection === "ai-usage" && <AiUsageSection />}
        {activeSection === "billing" && <BillingSection />}
      </motion.div>
    </div>
  )
}

function SettingsPage() {
  const isMobile = useBreakpoint("mobile")
  const [activeSection, setActiveSection] = useState<SectionId>("account")
  const [mobileSection, setMobileSection] = useState<SectionId | null>(null)

  if (isMobile && mobileSection) {
    return (
      <div className="flex flex-col h-dvh bg-muted dark:bg-card">
        <header className="flex items-center gap-2 px-4 h-11 border-b border-border/30 shrink-0 bg-background dark:bg-card">
          <Button variant="ghost" size="icon-sm" onClick={() => setMobileSection(null)} aria-label="Back to settings">
            <ArrowLeftIcon className="size-4" />
          </Button>
          <h1 className="font-medium text-sm">{SECTIONS.find((s) => s.id === mobileSection)?.label}</h1>
        </header>
        <div className="flex-1 min-h-0 bg-background">
          <SectionContent activeSection={mobileSection} />
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-dvh overflow-hidden bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
      <div className="flex flex-1 min-h-0 relative">
        {!isMobile && (
          <aside className="flex w-80 shrink-0 flex-col bg-muted dark:bg-card mac:w-[260px] mac:border-r mac:border-border/60 mac:bg-transparent mac:dark:bg-transparent">
            <SettingsSidebar activeSection={activeSection} onSectionChange={setActiveSection} />
          </aside>
        )}

        <main className="relative m-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border border-border/40 bg-background shadow-xs md:mb-3 md:mr-3 md:mt-3 md:rounded-2xl mac:md:m-0 mac:md:rounded-none">
          {isMobile ? (
            <>
              <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border/30 px-4">
                <Link
                  to="/home"
                  aria-label="Back to documents"
                  className="-ml-1 flex size-8 items-center justify-center rounded-md text-foreground/70 transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800"
                >
                  <ArrowLeftIcon className="size-4" />
                </Link>
                <h1 className="text-sm font-medium">Settings</h1>
              </header>
              <div className="flex-1 overflow-y-auto bg-background p-4 pt-5">
                <SectionNav
                  activeSection={activeSection}
                  onSectionChange={(section) => {
                    setActiveSection(section)
                    setMobileSection(section)
                  }}
                />
              </div>
            </>
          ) : (
            <SectionContent activeSection={activeSection} />
          )}
        </main>
      </div>
    </div>
  )
}
