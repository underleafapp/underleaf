import { useState } from "react"
import { SunIcon, MoonIcon, MonitorIcon, SignOutIcon, TrashIcon, SpinnerGapIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/lib/theme-provider"
import { createCheckoutSession, createPortalSession } from "@/lib/payments"
import { isDesktop } from "@/lib/desktop-env"
import { desktop } from "@/lib/desktop-bridge"
import { getApiUrl } from "@/lib/api-url"
import { Analytics } from "@/lib/analytics"
import { captureSentryException } from "@/lib/sentry"
import { toast } from "sonner"
import { CardGroup, SettingRow } from "./settings-primitives"

export function AccountSection() {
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
        await desktop.openExternal(url)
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
        await desktop.openExternal(url)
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

