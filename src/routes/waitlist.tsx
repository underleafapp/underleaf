import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router"
import { useState, useEffect } from "react"
import { useAuth, type WaitlistStatus } from "@/lib/auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { ArrowRightIcon, CheckIcon, GoogleLogo, GithubLogo } from "@phosphor-icons/react"
import { toast } from "sonner"
import { Analytics } from "@/lib/analytics"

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
        .catch(() => ({ waitlist: null }))
      if (me.waitlist?.access_granted) {
        throw redirect({ to: "/home" })
      }
    }
  },
  component: WaitlistPage,
})

function WaitlistPage() {
  const navigate = useNavigate()
  const { user, waitlist, refreshUser, signOut } = useAuth()
  const [email, setEmail] = useState("")
  const [inviteCodeInput, setInviteCodeInput] = useState("")
  const [joining, setJoining] = useState(false)
  const [redeeming, setRedeeming] = useState(false)
  const [localStatus, setLocalStatus] = useState<WaitlistStatus | null>(null)

  useEffect(() => {
    if (waitlist) setLocalStatus(waitlist)
  }, [waitlist])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const source = params.get("source")
    if (source) Analytics.waitlistClicked(source)
  }, [])

  const status = localStatus || waitlist

  const handleJoin = async () => {
    const emailVal = user ? user.email : email
    if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      toast.error("Enter a valid email")
      return
    }
    setJoining(true)
    try {
      const res = await fetch("/api/waitlist/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: emailVal }),
      })
      const data = await res.json()
      if (res.ok) {
        setLocalStatus({
          access_granted: false,
          position: data.position,
          status: data.status,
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
    const code = inviteCodeInput.trim().toUpperCase()
    if (!code || !code.startsWith("UNDER-")) {
      toast.error("Enter a valid invite code")
      return
    }
    setRedeeming(true)
    try {
      const res = await fetch("/api/waitlist/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      })
      const data = await res.json()
      if (res.ok) {
        toast.success("You're in! Welcome to Underleaf.")
        await refreshUser()
        navigate({ to: "/home" })
      } else {
        toast.error(data.error || "Invalid invite code")
      }
    } catch {
      toast.error("Something went wrong")
    } finally {
      setRedeeming(false)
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

  const renderPosition = (pos: number) => (
    <div className="space-y-4 p-6 rounded-xl bg-muted/30">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Your position</h2>
        <span className="font-pixel text-2xl text-primary">#{pos}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        You're on the waitlist. We'll email you when it's your turn.
      </p>
    </div>
  )

  const renderInviteRedeem = () => (
    <div className="space-y-3 p-6 rounded-xl bg-muted/30">
      <h2 className="text-sm font-semibold">Redeem an invite code</h2>
      <p className="text-xs text-muted-foreground">
        Someone gave you an invite code? Enter it here to skip the waitlist and get instant access.
      </p>
      <div className="flex gap-2">
        <Input
          type="text"
          placeholder="UNDER-XXXXXX"
          value={inviteCodeInput}
          onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === "Enter" && handleRedeem()}
          className="border-transparent font-mono text-xs tracking-wider"
        />
        <Button onClick={handleRedeem} disabled={redeeming} className="shrink-0 text-xs">
          {redeeming ? "..." : "Redeem"}
        </Button>
      </div>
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
            {user ? "You're on the list" : "Underleaf is invite only"}
          </h1>
          <div className="text-sm text-muted-foreground leading-relaxed space-y-1">
            <p>
              {user
                ? "Redeem an invite code for instant access."
                : "Get on the waitlist."
              }
            </p>
            {!user && (
              <p>Or use an invite code from someone who's already in.</p>
            )}
          </div>
        </div>

        {user ? (
          <>
            {status?.position
              ? renderPosition(status.position)
              : (
                <div className="space-y-4 p-6 rounded-xl bg-muted/30">
                  <h2 className="text-sm font-semibold">Join the waitlist</h2>
                  <Button onClick={handleJoin} disabled={joining} className="w-full">
                    {joining ? "..." : "Join"}
                  </Button>
                </div>
              )}
            <Marker variant="separator">
              <MarkerContent className="text-xs text-muted-foreground/60">
                Have an invite code?
              </MarkerContent>
            </Marker>
            {renderInviteRedeem()}
            <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
              <span>Signed in as {user.email}</span>
              <span className="text-muted-foreground/30">·</span>
              <button type="button" onClick={signOut} className="underline hover:text-foreground cursor-pointer">
                Sign out
              </button>
            </div>
            <div className="flex items-center justify-center gap-4 text-xs text-muted-foreground/50">
              <Link to="/" className="hover:text-foreground transition-colors">Home</Link>
              <Link to="/blog" className="hover:text-foreground transition-colors">Blog</Link>
              <Link to="/help" className="hover:text-foreground transition-colors">Help</Link>
            </div>
          </>
        ) : (
          <>
            {status?.position
              ? renderPosition(status.position)
              : (
                <div className="space-y-4 p-6 rounded-xl bg-muted/30">
                  <h2 className="text-sm font-semibold">Join the waitlist</h2>
                  <p className="text-xs text-muted-foreground">
                    Enter your email to get early access.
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
            <div className="text-center space-y-3">
              <p className="text-xs text-muted-foreground/60">
                {status?.position ? "Sign in to save your spot" : "or sign in with"}
              </p>
              <div className="flex gap-2">
                <a href="/api/auth/google" className="flex-1">
                  <Button variant="secondary" className="w-full gap-2 text-xs h-10">
                    <GoogleLogo className="size-4" />
                    Google
                  </Button>
                </a>
                <a href="/api/auth/github" className="flex-1">
                  <Button variant="secondary" className="w-full gap-2 text-xs h-10">
                    <GithubLogo className="size-4" />
                    GitHub
                  </Button>
                </a>
              </div>
              <p className="text-xs text-muted-foreground/40 pt-1">
                Have an invite code? Sign in to redeem it.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
