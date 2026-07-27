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
    if (user) {
      const me = await fetch("/api/auth/me", { credentials: "same-origin" })
        .then(async (r) => {
          if (!r.ok) return { waitlist: null }
          return r.json() as Promise<{ waitlist: { access_granted: boolean } }>
        })
      if (me.waitlist?.access_granted) {
        throw redirect({ to: "/home" })
      }
    }
  },
  component: WaitlistPage,
})

function WaitlistPage() {
  const { user, waitlist } = useAuth()
  const [email, setEmail] = useState("")
  const [checking, setChecking] = useState(false)
  const [joining, setJoining] = useState(false)
  const [checkResult, setCheckResult] = useState<{
    on_waitlist: boolean
    position?: number
    status?: string
  } | null>(null)
  const [localStatus, setLocalStatus] = useState<WaitlistStatus | null>(null)

  useEffect(() => {
    if (waitlist) setLocalStatus(waitlist)
  }, [waitlist])

  const status = localStatus || waitlist

  const handleCheck = async () => {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid email")
      return
    }
    setChecking(true)
    try {
      const res = await fetch(`/api/waitlist/status?email=${encodeURIComponent(email)}`)
      const data = await res.json()
      if (res.ok) {
        setCheckResult(data)
      } else {
        toast.error(data.error || "Failed to check status")
      }
    } catch {
      toast.error("Something went wrong")
    } finally {
      setChecking(false)
    }
  }

  const handleJoin = async () => {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid email")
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

  const renderPosition = (pos: number, refCode?: string | null) => (
    <div className="space-y-4 p-6 rounded-xl bg-muted/30">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Your position</h2>
        <span className="font-pixel text-2xl text-primary">#{pos}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        You're on the waitlist. We'll email you when it's your turn.
      </p>
      {refCode && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-muted/50">
          <code className="text-xs font-mono flex-1">{refCode}</code>
          <button type="button" onClick={copyReferral} className="shrink-0 text-muted-foreground hover:text-foreground cursor-pointer">
            <CopySimpleIcon className="size-4" />
          </button>
        </div>
      )}
    </div>
  )

  return (
    <div className="min-h-screen bg-background flex flex-col items-center p-6">
      <div className="max-w-md w-full space-y-8 mt-16 md:mt-32">
        <div className="text-center space-y-3">
          <Badge variant="outline" className="border-primary/40 text-primary font-pixel uppercase tracking-wider">
            Early Access
          </Badge>
          <h1 className="font-pixel text-2xl sm:text-3xl tracking-tight">
            Underleaf is invite only
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            We're letting people in gradually. Get on the waitlist or use an invite code from someone who's already in.
          </p>
        </div>

        {user ? (
          <>
            {status?.position
              ? renderPosition(status.position, status.referral_code)
              : (
                <div className="space-y-4 p-6 rounded-xl bg-muted/30">
                  <h2 className="text-sm font-semibold">Join the waitlist</h2>
                  <div className="flex gap-2">
                    <Input
                      type="email"
                      placeholder="you@email.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleJoin()}
                      className="border-transparent"
                    />
                    <Button onClick={handleJoin} disabled={joining} className="shrink-0">
                      {joining ? "..." : "Join"}
                    </Button>
                  </div>
                </div>
              )}
            {user && (
              <div className="text-center">
                <p className="text-xs text-muted-foreground">
                  Signed in as {user.email}
                </p>
              </div>
            )}
          </>
        ) : (
          <>
            {!checkResult ? (
              <div className="space-y-4 p-6 rounded-xl bg-muted/30">
                <h2 className="text-sm font-semibold">Check your status</h2>
                <p className="text-xs text-muted-foreground">
                  Enter your email to see your waitlist position or join the list.
                </p>
                <div className="flex gap-2">
                  <Input
                    type="email"
                    placeholder="you@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleCheck()}
                    className="border-transparent"
                  />
                  <Button onClick={handleCheck} disabled={checking} className="shrink-0">
                    {checking ? "..." : "Check"}
                  </Button>
                </div>
              </div>
            ) : checkResult.on_waitlist ? (
              <div className="space-y-4 p-6 rounded-xl bg-muted/30">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Your position</h2>
                  <span className="font-pixel text-2xl text-primary">#{checkResult.position}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  You're on the waitlist. We'll email you when it's your turn.
                </p>
              </div>
            ) : (
              <div className="space-y-4 p-6 rounded-xl bg-muted/30">
                <h2 className="text-sm font-semibold">Join the waitlist</h2>
                <p className="text-xs text-muted-foreground">
                  This email isn't on the waitlist yet.
                </p>
                <div className="flex gap-2">
                  <Input
                    type="email"
                    placeholder="you@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleJoin()}
                    className="border-transparent"
                  />
                  <Button onClick={handleJoin} disabled={joining} className="shrink-0">
                    {joining ? "..." : "Join"}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
