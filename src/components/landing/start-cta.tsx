import { Link } from "@tanstack/react-router"
import { ArrowRightIcon, SignInIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/lib/auth"
import { cn } from "@/lib/utils"
import { trackEvent } from "@/lib/analytics"

interface StartCtaProps {
  onSignIn: () => void
  showSignIn?: boolean
  fullWidth?: boolean
}

export function StartCta({ onSignIn, showSignIn = true, fullWidth }: StartCtaProps) {
  const { user } = useAuth()

  return (
    <div className="flex flex-col items-center gap-4">
      <div
        className={cn(
          "flex flex-wrap items-center justify-center gap-3",
          fullWidth && "w-full flex-col items-stretch sm:w-auto sm:flex-row sm:items-center"
        )}
      >
        {user ? <Link to="/home" className={cn("shrink-0", fullWidth && "w-full sm:w-auto")}>
          <Button
            className="h-11 px-7 text-sm bg-gradient-to-b from-foreground to-foreground/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] dark:shadow-[inset_0_1px_0_0_rgba(0,0,0,0.28)] w-full sm:w-auto"
            onClick={() => trackEvent("landing_cta_clicked", { action: user ? "dashboard" : "start_writing" })}
          >
            Go to dashboard
            <ArrowRightIcon />
          </Button>
        </Link> : <Button
          className={cn("h-11 px-7 text-sm bg-gradient-to-b from-foreground to-foreground/70 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] dark:shadow-[inset_0_1px_0_0_rgba(0,0,0,0.28)]", fullWidth ? "w-full sm:w-auto" : "shrink-0")}
          onClick={() => {
            trackEvent("landing_cta_clicked", { action: "start_writing" })
            onSignIn()
          }}
        >
          Start writing
          <ArrowRightIcon />
        </Button>}
        {showSignIn && (
          <Button variant="outline" className="h-11 px-7 text-sm bg-gradient-to-b from-white/70 to-white/20 hover:bg-card/60 dark:from-white/10 dark:to-white/5 w-full sm:w-auto" onClick={() => { trackEvent("landing_cta_clicked", { action: "sign_in" }); onSignIn() }}>
            <SignInIcon />
            Sign in
          </Button>
        )}
      </div>
    </div>
  )
}
