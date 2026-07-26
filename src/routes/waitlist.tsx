import { createFileRoute, Link, redirect } from "@tanstack/react-router"
import { useState, useEffect } from "react"
import { useAuth, type WaitlistStatus } from "@/lib/auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { ArrowRightIcon, CheckIcon, CopySimpleIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

export const Route = createFileRoute("/waitlist")({
  beforeLoad: async () => {
    const { getInitialAuthCheck } = await import("@/lib/auth")
    const user = await getInitialAuthCheck()
    if (!user) {
      throw redirect({ to: "/" })
    }
  },
  component: WaitlistPage,
})

function WaitlistPage() {
  const { user, waitlist, refreshUser } = useAuth()
  const [inviteCode, setInviteCode] = useState("")
  const [redeeming, setRedeeming] = useState(false)
  const [joinEmail, setJoinEmail] = useState("")
  const [joining, setJoining] = useState(false)
  const [localStatus, setLocalStatus] = useState<WaitlistStatus | null>(null)

  useEffect(() => {
    if (waitlist) setLocalStatus(waitlist)
  }, [waitlist])

  const status = localStatus || waitlist

  const handleJoin = async () => {
    if (!joinEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(joinEmail)) {
      toast.error("Please enter a valid email")
      return
    }
    setJoining(true)
    try {
      const res = await fetch("/api/waitlist/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: joinEmail }),
      })
      const data = await res.json()
      if (res.ok) {
        setLocalStatus({
          access_granted: false,
          position: data.position,
          status: data.status,
          referral_code: data.referral_code,
        })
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

  const handleRedeem = async () => {
    if (!inviteCode.trim()) {
      toast.error("Enter an invite code")
      return
    }
    setRedeeming(true)
    try {
      const res = await fetch("/api/waitlist/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: inviteCode.trim() }),
      })
      if (res.ok) {
        toast.success("Invite code accepted! You now have access.")
        await refreshUser()
      } else {
        const data = await res.json()
        toast.error(data.error || "Invalid invite code")
      }
    } catch {
      toast.error("Something went wrong")
    } finally {
      setRedeeming(false)
    }
  }

  const copyReferral = () => {
    if (status?.referral_code) {
      navigator.clipboard.writeText(status.referral_code)
      toast.success("Referral code copied!")
    }
  }

  if (status?.access_granted) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center space-y-6">
          <div className="size-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
            <CheckIcon className="size-8 text-primary" weight="regular" />
          </div>
          <h1 className="font-pixel text-2xl tracking-tight">You're in!</h1>
          <p className="text-sm text-muted-foreground">
            Your account has been granted access. Start creating beautiful PDFs.
          </p>
          <Link to="/home">
            <Button size="lg" className="h-10 px-5 text-sm rounded-xl">
              Go to Dashboard
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center p-6">
      <div className="max-w-md w-full space-y-8 mt-16 md:mt-32">
        <div className="text-center space-y-3">
          <Badge variant="outline" className="border-primary/40 text-primary font-pixel uppercase tracking-wider">
            Early Access
          </Badge>
          <h1 className="font-pixel text-2xl sm:text-3xl tracking-tight">
            Underleaf is in private beta
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            We're letting people in gradually. Get on the waitlist or use an invite code from someone who's already in.
          </p>
        </div>

        {!status?.position ? (
          <div className="space-y-4 p-6 rounded-xl border bg-card/40">
            <h2 className="text-sm font-semibold">Join the waitlist</h2>
            <div className="flex gap-2">
              <Input
                type="email"
                placeholder="you@email.com"
                value={joinEmail}
                onChange={(e) => setJoinEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleJoin()}
              />
              <Button onClick={handleJoin} disabled={joining} className="shrink-0">
                {joining ? "..." : "Join"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-6 rounded-xl border bg-card/40">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Your position</h2>
              <span className="font-pixel text-2xl text-primary">#{status.position}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              You're on the waitlist. We'll email you when it's your turn.
            </p>
            {status.referral_code && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-muted/50">
                <code className="text-xs font-mono flex-1">{status.referral_code}</code>
                <button onClick={copyReferral} className="shrink-0 text-muted-foreground hover:text-foreground cursor-pointer">
                  <CopySimpleIcon className="size-4" />
                </button>
              </div>
            )}
          </div>
        )}

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t" />
          </div>
          <div className="relative flex justify-center">
            <span className="bg-background px-3 text-xs text-muted-foreground">or</span>
          </div>
        </div>

        <div className="space-y-3 p-6 rounded-xl border bg-card/40">
          <h2 className="text-sm font-semibold">Have an invite code?</h2>
          <div className="flex gap-2">
            <Input
              placeholder="Enter invite code"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === "Enter" && handleRedeem()}
              className="font-mono text-xs uppercase"
            />
            <Button onClick={handleRedeem} disabled={redeeming} className="shrink-0">
              {redeeming ? "..." : "Redeem"}
            </Button>
          </div>
        </div>

        {user && (
          <div className="text-center">
            <p className="text-xs text-muted-foreground">
              Signed in as {user.email}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
