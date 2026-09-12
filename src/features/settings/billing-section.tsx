import { useState } from "react"
import { CheckIcon, CreditCardIcon, SpinnerGapIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/lib/auth"
import { useSubscription } from "@/hooks/use-subscription"
import { createCheckoutSession, createPortalSession } from "@/lib/payments"
import { isDesktop } from "@/lib/desktop-env"
import { desktop } from "@/lib/desktop-bridge"
import { toast } from "sonner"
import { CardGroup, SettingRow } from "./settings-primitives"

export function BillingSection() {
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
        await desktop.openExternal(url)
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
        await desktop.openExternal(url)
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

