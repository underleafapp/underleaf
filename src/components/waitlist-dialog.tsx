import { useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { CheckIcon, ArrowRightIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

interface WaitlistDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  feature: string
}

export function WaitlistDialog({ open, onOpenChange, feature }: WaitlistDialogProps) {
  const [email, setEmail] = useState("")
  const [joining, setJoining] = useState(false)
  const [joined, setJoined] = useState(false)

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Underleaf is invite only</DialogTitle>
          <DialogDescription>
            {feature} is not available for anonymous users.
            Join the waitlist or sign in with an invite code to get full access.
          </DialogDescription>
        </DialogHeader>
        {joined ? (
          <div className="flex flex-col items-center gap-3 py-2">
            <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-primary/10 text-primary">
              <CheckIcon className="size-4" weight="regular" />
              <span className="text-sm font-medium">You're on the waitlist!</span>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={() => { window.location.href = "/api/auth/google" }}>
                Sign in with invite code
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                Got it
              </Button>
            </div>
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
              onClick={() => {
                window.location.href = "/api/auth/google"
              }}
            >
              Sign in with invite code
            </Button>
            <p className="text-xs text-center text-muted-foreground/60">
              Already have access?{" "}
              <a href="/api/auth/google" className="underline underline-offset-2 hover:text-foreground transition-colors">
                Sign in
              </a>
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
