import { useState, useEffect, useRef } from "react"
import { Timer, LogIn, Sparkles, RefreshCw } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

interface RateLimitDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  plan: string
  retryAfter?: number | null
  type: "kv" | "model" | "both_models"
}

function getMessages(plan: string, type: string) {
  if (type === "both_models") {
    return {
      title: "All AI Models Unavailable",
      description: "Both AI models are experiencing high traffic. Please wait before sending another message.",
      retryLabel: "Try again",
      showCtas: false,
    }
  }
  if (plan === "premium") {
    return {
      title: "Rate Limit Reached",
      description: "You've hit the request limit for a short period. Please wait a moment before sending another message.",
      retryLabel: "Try again",
      showCtas: false,
    }
  }
  if (plan === "free") {
    return {
      title: "Rate Limit Reached",
      description: "You've hit the request limit. Subscribe to increase your limit, or wait before retrying.",
      retryLabel: "Retry",
      showCtas: true,
      ctaLabel: "Subscribe",
      ctaIcon: Sparkles,
    }
  }
  return {
    title: "Rate Limit Reached",
    description: "You've hit the request limit. Log in to increase your limit, or wait before retrying.",
    retryLabel: "Retry",
    showCtas: true,
    ctaLabel: "Log in",
    ctaIcon: LogIn,
  }
}

async function createCheckout(plan: string): Promise<string | null> {
  try {
    const res = await fetch("/api/payments/create-checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan }),
    })
    if (!res.ok) return null
    const data = await res.json()
    return data.checkout_url ?? null
  } catch {
    return null
  }
}

export function RateLimitDialog({ open, onOpenChange, plan, retryAfter, type }: RateLimitDialogProps) {
  const [countdown, setCountdown] = useState(retryAfter ?? 0)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [subscribing, setSubscribing] = useState(false)
  const countdownActive = countdown > 0

  useEffect(() => {
    setCountdown(retryAfter ?? 0)
  }, [retryAfter, open])

  useEffect(() => {
    if (countdown > 0 && !intervalRef.current) {
      intervalRef.current = setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            if (intervalRef.current) clearInterval(intervalRef.current)
            intervalRef.current = null
            return 0
          }
          return prev - 1
        })
      }, 1000)
    }
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [countdown])

  const messages = getMessages(plan, type)
  const CtaIcon = messages.ctaIcon

  const handleCta = async () => {
    if (plan === "anonymous") {
      window.location.href = "/api/auth/google"
      return
    }
    setSubscribing(true)
    const url = await createCheckout("monthly")
    if (url) {
      window.location.href = url
    } else {
      setSubscribing(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{messages.title}</DialogTitle>
          <DialogDescription>
            {messages.description}
          </DialogDescription>
        </DialogHeader>

        {countdownActive && (
          <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
            <Timer className="size-4" />
            <span>Retry available in <strong>{countdown}s</strong></span>
          </div>
        )}

        <DialogFooter>
          {messages.showCtas && CtaIcon && (
            <Button
              variant="outline"
              onClick={handleCta}
              disabled={subscribing}
            >
              <CtaIcon data-icon="inline-start" />
              {subscribing ? "Opening…" : messages.ctaLabel}
            </Button>
          )}
          <DialogClose render={
            <Button variant={countdownActive ? "outline" : "default"} disabled={countdownActive}>
              <RefreshCw data-icon="inline-start" />
              {messages.retryLabel}
              {countdownActive && ` (${countdown}s)`}
            </Button>
          } />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
