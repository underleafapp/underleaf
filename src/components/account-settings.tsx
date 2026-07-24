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
import { useAuth } from "@/lib/auth"
import { createCheckoutSession, createPortalSession } from "@/lib/payments"
import { SignOutIcon, SparkleIcon, SpinnerGapIcon, KeyIcon } from "@phosphor-icons/react"
import { toast } from "sonner"
import { ApiKeySettings } from "@/components/api-key-settings"

export function AccountSettings({ children, defaultOpen }: { children: React.ReactNode; defaultOpen?: boolean }) {
  const { user } = useAuth()
  const [showUpgrade, setShowUpgrade] = useState(defaultOpen ?? false)
  const [showApiKeys, setShowApiKeys] = useState(false)
  const [loading, setLoading] = useState<string | null>(null)

  if (!user) return null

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

  const isPremium = user.plan === "premium"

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
          <SignOutButton />
        </DropdownMenuContent>
      </DropdownMenu>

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
