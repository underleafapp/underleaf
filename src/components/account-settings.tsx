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
import { LogOut, Sparkles, Loader2 } from "lucide-react"
import { toast } from "sonner"

export function AccountSettings({ children, defaultOpen }: { children: React.ReactNode; defaultOpen?: boolean }) {
  const { user } = useAuth()
  const [showUpgrade, setShowUpgrade] = useState(defaultOpen ?? false)
  const [loading, setLoading] = useState<string | null>(null)

  if (!user) return null

  const handleUpgrade = async (plan: "monthly" | "quarterly") => {
    setLoading(plan)
    try {
      const res = await fetch("/api/payments/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error ?? "Failed to create checkout")
      }
      const data = await res.json()
      if (data.checkout_url) {
        window.location.href = data.checkout_url
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(null)
    }
  }

  const handlePortal = async () => {
    setLoading("portal")
    try {
      const res = await fetch("/api/payments/portal", {
        method: "POST",
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error ?? "Failed to open portal")
      }
      const data = await res.json()
      if (data.portal_url) {
        window.location.href = data.portal_url
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(null)
    }
  }

  const isPremium = user.plan === "premium"

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <div className="flex items-center gap-3 px-1.5 py-2">
            <Avatar size="default">
              {user.avatar_url ? (
                <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
              ) : (
                <AvatarFallback>{user.email.charAt(0).toUpperCase()}</AvatarFallback>
              )}
            </Avatar>
            <div className="flex flex-col gap-0">
              <span className="font-medium text-sm">{user.name ?? "User"}</span>
              <span className="text-xs text-muted-foreground">{user.email}</span>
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
          {isPremium ? (
            <DropdownMenuItem onClick={handlePortal} disabled={loading === "portal"}>
              {loading === "portal" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              Manage Subscription
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => setShowUpgrade(true)}>
              <Sparkles className="size-4" />
              Upgrade to Premium
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <SignOutButton />
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={showUpgrade} onOpenChange={setShowUpgrade}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Upgrade to Premium</DialogTitle>
            <DialogDescription>
              Choose a plan that works for you. Cancel anytime.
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
              <span className="font-medium">Monthly</span>
              <span className="text-muted-foreground">
                {loading === "monthly" ? <Loader2 className="size-4 animate-spin" /> : "₹99/mo"}
              </span>
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="justify-between opacity-60"
              disabled
            >
              <span className="font-medium">Quarterly</span>
              <span className="text-muted-foreground">Coming soon</span>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground text-center">
            You'll be redirected to our payment partner to complete the purchase.
          </p>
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
      <LogOut className="size-4" />
      Sign out
    </DropdownMenuItem>
  )
}
