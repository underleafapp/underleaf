import { useState } from "react"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAuth } from "@/lib/auth"
import { createCheckoutSession, createPortalSession } from "@/lib/payments"
import { SignOutIcon, SparkleIcon, SpinnerGapIcon, KeyIcon, TrashIcon } from "@phosphor-icons/react"
import { captureSentryException } from "@/lib/sentry"
import { toast } from "sonner"
import { ApiKeySettings } from "@/components/api-key-settings"

export function AccountSettings({ children, defaultOpen }: { children: React.ReactNode; defaultOpen?: boolean }) {
  const { user, signOut } = useAuth()
  const [showUpgrade, setShowUpgrade] = useState(defaultOpen ?? false)
  const [showApiKeys, setShowApiKeys] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [loading, setLoading] = useState<string | null>(null)

  if (!user) return null

  const handleUpgrade = async (plan: "monthly" | "quarterly") => {
    setLoading(plan)
    try {
      const url = await createCheckoutSession(plan)
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "upgradeCheckout" })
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
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "portalSession" })
      setLoading(null)
    }
  }

  const isPremium = user.plan === "premium"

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
    } catch (err) {
      toast.error("Failed to deactivate account")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "deleteAccount" })
      setDeleting(false)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 p-1.5">
          <div className="flex items-center gap-3 px-2.5 py-2.5 pr-4">
            <Avatar size="default" className="shrink-0">
              {user.avatar_url ? (
                <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
              ) : (
                <AvatarFallback>{user.email.charAt(0).toUpperCase()}</AvatarFallback>
              )}
            </Avatar>
            <div className="flex flex-col gap-0.5 min-w-0 flex-1 pr-2">
              <span className="font-medium text-sm truncate">{user.name ?? "User"}</span>
              <span className="text-xs text-muted-foreground truncate">{user.email}</span>
              <span className="text-[11px] text-muted-foreground capitalize">
                {isPremium ? (
                  <span className="text-amber-500 font-medium">Premium</span>
                ) : (
                  `Plan: ${user.plan}`
                )}
              </span>
            </div>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setShowApiKeys(true)}>
            <KeyIcon className="size-4" />
            API Keys
          </DropdownMenuItem>
          {isPremium ? (
            <DropdownMenuItem onClick={handlePortal} disabled={loading === "portal"}>
              {loading === "portal" ? (
<SpinnerGapIcon className="size-4 animate-spin" />
              ) : (
<SparkleIcon className="size-4" />
              )}
              Manage Subscription
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => setShowUpgrade(true)}>
              <SparkleIcon className="size-4" />
              Start free trial
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              setShowDelete(true)
              setDeleteConfirm("")
            }}
            className="text-destructive focus:text-destructive"
          >
            <TrashIcon className="size-4" />
            Delete Account
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <SignOutButton />
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={showDelete} onOpenChange={(open) => { if (!deleting) setShowDelete(open) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">Delete Account</DialogTitle>
            <DialogDescription>
              This will deactivate your account. Your drafts and data will be preserved.
              You can reactivate your account at any time by signing in again.
              {isPremium && " If you have an active subscription, please cancel it through the billing portal first."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <p className="text-sm text-muted-foreground">
              Type <span className="font-semibold text-foreground">DELETE</span> to confirm:
            </p>
            <Input
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="DELETE"
              disabled={deleting}
              autoComplete="off"
            />
            <div className="flex gap-3 justify-end">
              <Button variant="outline" onClick={() => setShowDelete(false)} disabled={deleting}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleDeleteAccount}
                disabled={deleteConfirm !== "DELETE" || deleting}
              >
                {deleting ? <SpinnerGapIcon className="size-4 animate-spin" /> : "Delete Account"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ApiKeySettings open={showApiKeys} onOpenChange={setShowApiKeys} />

      <Dialog open={showUpgrade} onOpenChange={setShowUpgrade}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start your 7-day free trial</DialogTitle>
            <DialogDescription>
              Try Premium free for 7 days. Cancel anytime.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-4">
            <Button
              variant="default"
              size="lg"
              className="justify-between"
              onClick={() => handleUpgrade("monthly")}
              disabled={loading !== null}
            >
              <span className="font-medium">Start free trial</span>
              <span className="text-muted-foreground">
                {loading === "monthly" ? <SpinnerGapIcon className="size-4 animate-spin" /> : "7 days free, then ₹99/mo"}
              </span>
            </Button>
            <p className="text-xs text-center text-muted-foreground/60">
              <span className="underline underline-offset-2 cursor-pointer hover:text-foreground transition-colors" onClick={() => toast("Ultra is coming soon with 10× higher AI limits, white-label PDFs, and more.")}>
                Ultra tier
              </span>{" "}coming soon with 10× higher AI limits.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function SignOutButton() {
  const { signOut } = useAuth()
  return (
    <DropdownMenuItem onClick={async () => {
      await signOut()
      window.location.reload()
    }}>
      <SignOutIcon className="size-4" />
      Sign out
    </DropdownMenuItem>
  )
}
