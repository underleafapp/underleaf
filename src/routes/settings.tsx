import { createFileRoute, Link } from "@tanstack/react-router"
import { useState } from "react"
import { motion } from "motion/react"
import {
  SunIcon,
  MoonIcon,
  MonitorIcon,
  SignOutIcon,
  KeyIcon,
  SparkleIcon,
  TrashIcon,
  SpinnerGapIcon,
  ArrowLeftIcon,
  ShieldIcon,
  CreditCardIcon,
  ClockIcon,
  UserCircleIcon,
  RobotIcon,
  CheckIcon,
  ListIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { useBreakpoint } from "@/lib/use-media-query"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/lib/theme-provider"
import { usePrivacySettings } from "@/lib/use-privacy-settings"
import { useAnalyticsConsent } from "@/hooks/use-analytics-consent"
import { createCheckoutSession, createPortalSession } from "@/lib/payments"
import { ApiKeySettings } from "@/components/api-key-settings"
import { AppSidebar } from "@/components/app-sidebar"
import { Sheet, SheetContent } from "@/components/ui/sheet"
import { Analytics } from "@/lib/analytics"
import { toast } from "sonner"

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
})

const SECTIONS = [
  { id: "account", label: "Account", icon: UserCircleIcon },
  { id: "privacy", label: "Privacy", icon: ShieldIcon },
  { id: "ai-usage", label: "AI & Usage", icon: RobotIcon },
  { id: "billing", label: "Billing", icon: CreditCardIcon },
  { id: "activity", label: "Activity", icon: ClockIcon },
] as const

type SectionId = (typeof SECTIONS)[number]["id"]

function CardGroup({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-neutral-100/70 dark:bg-neutral-800/40 border border-border/30">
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
    <button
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
  const [showApiKeys, setShowApiKeys] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [loading, setLoading] = useState<string | null>(null)

  if (!user) return null

  const isPremium = user.plan === "premium"

  const handleUpgrade = async (plan: "monthly" | "quarterly") => {
    setLoading(plan)
    try {
      const url = await createCheckoutSession(plan)
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      setLoading(null)
    }
  }

  const handlePortal = async () => {
    setLoading("portal")
    try {
      const url = await createPortalSession()
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open subscription management")
      setLoading(null)
    }
  }

  const handleDeleteAccount = async () => {
    setDeleting(true)
    try {
      const res = await fetch("/api/auth/delete-account", {
        method: "POST",
        credentials: "same-origin",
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
    } catch {
      toast.error("Failed to deactivate account")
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
                <button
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
        <SettingRow
          label="API Keys"
          description="Configure OpenAI and Gemini API keys"
          control={
            <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={() => setShowApiKeys(true)}>
              <KeyIcon className="size-3.5" />
              Manage
            </Button>
          }
        />
        {isPremium ? (
          <SettingRow
            label="Subscription"
            description="Manage your Premium plan"
            control={
              <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={handlePortal} disabled={loading === "portal"}>
                {loading === "portal" ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <SparkleIcon className="size-3.5" />}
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
                {loading === "monthly" ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <SparkleIcon className="size-3.5" />}
                Start trial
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
            <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={async () => { await signOut(); window.location.reload() }}>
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
          <Button variant="destructive" size="sm" className="text-xs gap-1.5 shrink-0" onClick={() => { setShowDelete(true); setDeleteConfirm("") }}>
            <TrashIcon className="size-3.5" />
            Delete
          </Button>
        </div>
      </CardGroup>

      <ApiKeySettings open={showApiKeys} onOpenChange={setShowApiKeys} />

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
              <Button variant="outline" onClick={() => setShowDelete(false)} disabled={deleting}>Cancel</Button>
              <Button variant="destructive" onClick={handleDeleteAccount} disabled={deleteConfirm !== "DELETE" || deleting}>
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
  const { draftSync, setDraftSync } = usePrivacySettings()
  const { analyticsOptedOut, setAnalyticsOptOut } = useAnalyticsConsent()

  return (
    <div className="space-y-4">
      <CardGroup title="Data & Sync">
        <SettingRow id="s-page-cloud-sync" label="Cloud Sync" description="Back up drafts to the cloud"
          control={<Switch checked={draftSync} onChange={() => setDraftSync(!draftSync)} />}
        />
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

function AiUsageSection() {
  return (
    <div className="space-y-4">
      <CardGroup title="AI Usage">
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <RobotIcon className="size-10 text-muted-foreground/20 mb-3" />
          <p className="text-sm text-muted-foreground">AI usage tracking coming soon</p>
          <p className="text-xs text-muted-foreground/50 mt-1">Your AI agent usage and limits will appear here once the feature is available.</p>
        </div>
      </CardGroup>
    </div>
  )
}

function BillingSection() {
  const { user } = useAuth()
  const [loading, setLoading] = useState<string | null>(null)

  if (!user) return null

  const isPremium = user.plan === "premium"

  const handleUpgrade = async (plan: "monthly" | "quarterly") => {
    setLoading(plan)
    try {
      const url = await createCheckoutSession(plan)
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      setLoading(null)
    }
  }

  const handlePortal = async () => {
    setLoading("portal")
    try {
      const url = await createPortalSession()
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open subscription management")
      setLoading(null)
    }
  }

  return (
    <div className="space-y-4">
      <CardGroup title="Current Plan">
        <div className="py-2">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold text-base capitalize">{user.plan}</p>
              <p className="text-sm text-muted-foreground">
                {isPremium ? "You have access to all Premium features" : "You are on the free plan"}
              </p>
            </div>
            {isPremium ? (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400">Active</span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground">Free</span>
            )}
          </div>
        </div>
      </CardGroup>

      {isPremium ? (
        <CardGroup title="Subscription">
          <SettingRow label="Manage Subscription" description="View or change your plan, billing details, and payment history"
            control={
              <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={handlePortal} disabled={loading === "portal"}>
                {loading === "portal" ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <SparkleIcon className="size-3.5" />}
                Open portal
              </Button>
            }
          />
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
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Local drafts</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Basic templates</li>
                </ul>
                <Button variant="outline" size="sm" className="w-full text-xs" disabled>Current plan</Button>
              </div>
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/40 bg-amber-50/50 dark:bg-amber-900/10 p-3 space-y-2">
                <p className="text-xs font-medium text-amber-600 dark:text-amber-400 uppercase tracking-wider">Premium</p>
                <p className="text-2xl font-semibold">₹99<span className="text-xs font-normal text-muted-foreground">/mo</span></p>
                <ul className="text-xs text-muted-foreground space-y-1">
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Everything in Free</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />AI Agent access</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />Cloud sync</li>
                  <li className="flex items-center gap-1.5"><CheckIcon className="size-3 text-green-500" weight="bold" />DOCX export</li>
                </ul>
                <Button size="sm" className="w-full text-xs gap-1.5" onClick={() => handleUpgrade("monthly")} disabled={loading !== null}>
                  {loading === "monthly" ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <SparkleIcon className="size-3.5" />}
                  Start 7-day free trial
                </Button>
              </div>
            </div>
            <p className="text-xs text-center text-muted-foreground/60">
              <span className="underline underline-offset-2 cursor-pointer hover:text-foreground transition-colors" onClick={() => toast("Ultra is coming soon with 10x higher AI limits, white-label PDFs, and more.")}>
                Ultra tier
              </span> coming soon with 10x higher AI limits.
            </p>
          </div>
        </CardGroup>
      )}

      <CardGroup title="Payment Method">
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <CreditCardIcon className="size-8 text-muted-foreground/20 mb-2" />
          <p className="text-sm text-muted-foreground">No payment method on file</p>
          <p className="text-xs text-muted-foreground/50 mt-0.5">
            {isPremium ? "Your subscription is managed through Dodo Payments" : "Payment information will appear after upgrading"}
          </p>
        </div>
      </CardGroup>
    </div>
  )
}

function ActivitySection() {
  return (
    <div className="space-y-4">
      <CardGroup title="Recent Activity">
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <ClockIcon className="size-10 text-muted-foreground/20 mb-3" />
          <p className="text-sm text-muted-foreground">Activity log coming soon</p>
          <p className="text-xs text-muted-foreground/50 mt-1">Your recent document edits, exports, and other actions will appear here.</p>
        </div>
      </CardGroup>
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
        <button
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

function SectionContent({ activeSection }: { activeSection: SectionId }) {
  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <motion.div key={activeSection} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
        {activeSection === "account" && <AccountSection />}
        {activeSection === "privacy" && <PrivacySection />}
        {activeSection === "ai-usage" && <AiUsageSection />}
        {activeSection === "billing" && <BillingSection />}
        {activeSection === "activity" && <ActivitySection />}
      </motion.div>
    </div>
  )
}

function SettingsPage() {
  const isMobile = useBreakpoint("mobile")
  const [sheetOpen, setSheetOpen] = useState(false)
  const [activeSection, setActiveSection] = useState<SectionId>("account")
  const [mobileSection, setMobileSection] = useState<SectionId | null>(null)

  if (isMobile && mobileSection) {
    return (
      <div className="flex flex-col h-dvh bg-muted dark:bg-card">
        <header className="flex items-center gap-2 px-4 h-11 border-b border-border/30 shrink-0 bg-background dark:bg-card">
          <Button variant="ghost" size="icon-sm" onClick={() => setMobileSection(null)} aria-label="Back">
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
    <div className="flex flex-col h-dvh overflow-hidden bg-muted dark:bg-card">
      <div className="flex flex-1 min-h-0 relative">
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <aside className="hidden md:flex flex-col shrink-0 w-80 bg-muted dark:bg-card">
            <AppSidebar onClose={() => setSheetOpen(false)} />
          </aside>
          <SheetContent side="left" className="w-80 p-0" showCloseButton={false}>
            <AppSidebar onClose={() => setSheetOpen(false)} />
          </SheetContent>

          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-none md:rounded-2xl m-0 md:mb-3 md:mr-3 md:mt-3">
            {isMobile && (
              <div className="flex items-center gap-2 px-4 h-11 border-b border-border/30 shrink-0">
                <button
                  onClick={() => setSheetOpen(true)}
                  className="size-8 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors text-foreground/70 -ml-1 shrink-0"
                  aria-label="Open navigation"
                >
                  <ListIcon className="size-5" />
                </button>
                <h1 className="text-sm font-medium">Settings</h1>
              </div>
            )}
            <div className="flex-1 flex min-h-0">
              {isMobile ? (
                <div className="flex-1 p-4 pt-5 bg-background overflow-y-auto">
                  <SectionNav activeSection={activeSection} onSectionChange={(s) => setMobileSection(s)} />
                </div>
              ) : (
                <>
                  <aside className="w-48 shrink-0 border-r border-border/30 bg-muted/30 dark:bg-neutral-900/20 overflow-y-auto">
                    <div className="p-4 pt-5">
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-1 pb-3">Settings</p>
                      <SectionNav activeSection={activeSection} onSectionChange={setActiveSection} />
                    </div>
                  </aside>
                  <div className="flex-1 min-w-0 flex flex-col bg-background">
                    <SectionContent activeSection={activeSection} />
                  </div>
                </>
              )}
            </div>
          </main>
        </Sheet>
      </div>
    </div>
  )
}
