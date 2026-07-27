import { useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { CheckIcon, ArrowRightIcon, GoogleLogo, GithubLogo } from "@phosphor-icons/react"
import { Marker, MarkerContent } from "@/components/ui/marker"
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
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [position, setPosition] = useState<number | null>(null)

  const handleSubmit = async () => {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid email")
      return
    }
    setLoading(true)
    try {
      const statusRes = await fetch(`/api/waitlist/status?email=${encodeURIComponent(email)}`)
      if (!statusRes.ok) throw new Error("Failed to check waitlist status")
      const statusData = await statusRes.json()
      if (statusData.on_waitlist) {
        setDone(true)
        setPosition(statusData.position)
        toast.success(`You're #${statusData.position} on the waitlist!`)
      } else {
        const joinRes = await fetch("/api/waitlist/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        })
        if (!joinRes.ok) throw new Error("Failed to join waitlist")
        const joinData = await joinRes.json()
          setDone(true)
          setPosition(joinData.position)
          Analytics.waitlistClicked(source)
          toast.success(`You're #${joinData.position} on the waitlist!`)
        } else {
          toast.error(joinData.error || "Failed to join waitlist")
        }
      }
    } catch {
      toast.error("Something went wrong")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="flex flex-col gap-1 items-start">
          <img src="/underleaf-icon.png" alt="Underleaf" className="size-8 mb-1" />
          <DialogTitle className="text-base font-semibold">Underleaf is invite only</DialogTitle>
          {!done && (
            <DialogDescription className="text-xs text-muted-foreground leading-normal">
              {feature === "PDF download" ? `Unlimited ${feature}` : feature} is not available for anonymous users.
            </DialogDescription>
          )}
        </DialogHeader>

        {!done && (
          <div className="flex flex-col gap-2 py-2 text-xs">
            <div className="text-muted-foreground font-medium text-[11px] uppercase tracking-wider">
              What you get when you join:
            </div>
            <ul className="flex flex-col gap-2 rounded-lg bg-muted/30 p-3">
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

        {done ? (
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
                onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
                className="h-10 text-sm bg-muted/70 border-transparent"
              />
              <Button size="lg" className="h-10 px-5 text-sm rounded-xl shrink-0" onClick={handleSubmit} disabled={loading}>
                {loading ? "..." : "Join Waitlist"}
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </div>
            <Marker variant="separator">
              <MarkerContent className="text-xs text-muted-foreground/60">
                Already have access?
              </MarkerContent>
            </Marker>
            <div className="flex flex-col gap-2">
              <a href="/api/auth/google" className="w-full">
                <Button variant="outline" className="w-full h-10 text-sm rounded-xl gap-2">
                  <GoogleLogo className="size-4 shrink-0" />
                  Sign in with Google
                </Button>
              </a>
              <a href="/api/auth/github" className="w-full">
                <Button variant="outline" className="w-full h-10 text-sm rounded-xl gap-2">
                  <GithubLogo className="size-4 shrink-0" />
                  Sign in with GitHub
                </Button>
              </a>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
