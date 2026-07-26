import { useCallback, useState } from "react"
import { useLocation } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { dismissNotice, isNoticeDismissed } from "@/lib/consent-manager"

export function CookieNotice() {
  const location = useLocation()
  const [hidden, setHidden] = useState(isNoticeDismissed)

  const handleDismiss = useCallback(() => {
    dismissNotice()
    setHidden(true)
  }, [])

  if (hidden || location.pathname === "/") return null

  return (
    <div className="fixed bottom-0 sm:bottom-4 sm:right-4 z-50 sm:max-w-xs w-full sm:w-auto rounded-none sm:rounded-xl border border-border/50 bg-background/95 backdrop-blur-sm shadow-lg p-4">
      <p className="text-xs text-muted-foreground leading-relaxed mb-3">
        We use analytics to improve Underleaf. You can disable this in{" "}
        <a href="/privacy" className="text-foreground underline underline-offset-2 hover:text-primary transition-colors">
          Privacy Settings
        </a>.
      </p>
      <Button size="xs" onClick={handleDismiss} className="w-full">
        Got it
      </Button>
    </div>
  )
}
