import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { CheckIcon, ArrowRightIcon } from "@phosphor-icons/react"
import { toast } from "sonner"
import { Analytics } from "@/lib/analytics"

interface WaitlistDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  feature: string
  source?: string
}

export function WaitlistDialog({ open, onOpenChange, feature, source = "waitlist_dialog" }: WaitlistDialogProps) {
  const [email, setEmail] = useState("")
  const [joining, setJoining] = useState(false)
  const [joined, setJoined] = useState(false)
  const [position, setPosition] = useState<number | null>(null)

  const handleJoin = async () => {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Please enter a valid email")
      return
    }
    setJoining(true)
    try {
      const res = await fetch("/api/waitlist/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })
      const data = await res.json()
      if (res.ok) {
        setJoined(true)
        setPosition(data.position)
        Analytics.waitlistClicked(source)
        toast.success(`You're #${data.position} on the waitlist!`)
      } else {
        toast.error(data.error || "Failed to join waitlist")
      }
    } catch {
      toast.error("Something went wrong")
    } finally {
      setJoining(false)
    }
  }

  const handleSignInWithInvite = () => {
    Analytics.waitlistClicked(source)
    window.location.href = "/api/auth/google"
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="flex flex-col gap-1 items-start">
          <img src="/underleaf-icon.png" alt="Underleaf" className="size-8 mb-1" />
          <DialogTitle className="text-base font-semibold">Underleaf is invite only</DialogTitle>
          {!joined && (
            <DialogDescription className="text-xs text-muted-foreground leading-normal">
              {feature === "PDF download" ? `Unlimited ${feature}` : feature} is not available for anonymous users.
              Join the waitlist or sign in with an invite code to get full access.
            </DialogDescription>
          )}
        </DialogHeader>

        {!joined && (
          <div className="flex flex-col gap-2 py-2 text-xs">
            <div className="text-muted-foreground font-medium text-[11px] uppercase tracking-wider">
              What you get when you join:
            </div>
            <ul className="flex flex-col gap-2 rounded-lg border border-border/60 bg-muted/30 p-3">
              <li className="flex items-center gap-2 text-foreground/90">
                <CheckIcon className="size-4 shrink-0 text-primary" />
                <span>AI Agent access</span>
              </li>
              <li className="flex items-center gap-2 text-foreground/90">
                <CheckIcon className="size-4 shrink-0 text-primary" />
                <span>Unlimited PDF downloads</span>
              </li>
              <li className="flex items-center gap-2 text-foreground/90">
                <CheckIcon className="size-4 shrink-0 text-primary" />
                <span>DOCX, PDF & code file imports</span>
              </li>
              <li className="flex items-center gap-2 text-foreground/90">
                <CheckIcon className="size-4 shrink-0 text-primary" />
                <span>Unlimited documents & saved sessions</span>
              </li>
            </ul>
          </div>
        )}

        {joined ? (
          <div className="flex flex-col items-center gap-4 py-2">
            <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-primary/10 text-primary">
              <CheckIcon className="size-4" weight="regular" />
              <span className="text-sm font-medium">You're on the waitlist!</span>
            </div>
            <p className="text-sm text-muted-foreground text-center">
              You're #{position}. We'll email you when it's your turn.
            </p>
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Got it
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 pt-2">
            <div className="flex gap-2">
              <Input
                type="email"
                placeholder="you@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleJoin()}
                className="h-10 text-sm"
              />
              <Button size="lg" className="h-10 px-5 text-sm rounded-xl shrink-0" onClick={handleJoin} disabled={joining}>
                {joining ? "..." : "Join Waitlist"}
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </div>
            <Button
              variant="outline"
              size="lg"
              className="justify-center gap-2"
              onClick={handleSignInWithInvite}
            >
              Sign in with invite code
            </Button>
            <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground/60">
              <Link to="/waitlist" className="hover:text-foreground underline underline-offset-2 transition-colors">
                Check your status
              </Link>
              <span className="text-muted-foreground/30">|</span>
              <span>
                Already have access?{" "}
                <a href="/api/auth/google" className="hover:text-foreground underline underline-offset-2 transition-colors">
                  Sign in
                </a>
              </span>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
