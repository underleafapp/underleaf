import { useState, useEffect, useRef } from "react"
import { TimerIcon, SignInIcon, SparkleIcon, KeyIcon, ArrowsClockwiseIcon } from "@phosphor-icons/react"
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
import { toast } from "sonner"
import { createCheckoutSession } from "@/lib/payments"

interface RateLimitDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  plan: string
  retryAfter?: number | null
  type: "kv" | "model" | "both_models"
  hasApiKeys?: boolean
  onConfigureApiKeys?: () => void
}

function getMessages(plan: string, type: string, hasApiKeys: boolean) {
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
  if (hasApiKeys) {
    return {
      title: "Rate Limit Reached",
      description: "Your API key's rate limit has been reached. Please wait a moment before retrying.",
      retryLabel: "Try again",
      showCtas: false,
    }
  }
  if (plan === "free") {
    return {
      title: "Rate Limit Reached",
      description: "You've hit the request limit. Start a free trial for higher limits, or bring your own API key to bypass limits entirely.",
      retryLabel: "Retry",
      showCtas: true,
      ctaLabel: "Start free trial",
      ctaIcon: SparkleIcon,
      secondaryCtaLabel: "Use your own key",
secondaryCtaIcon: KeyIcon,
    }
  }
  return {
    title: "Rate Limit Reached",
    description: "You've hit the request limit. Log in to increase your limit, or bring your own API key to bypass limits entirely.",
    note: "Current model shares rate limits with all users. Sign in for dedicated capacity.",
    retryLabel: "Retry",
    showCtas: true,
    ctaLabel: "Log in",
    ctaIcon: SignInIcon,
    secondaryCtaLabel: "Use your own key",
    secondaryCtaIcon: KeyIcon,
  }
}

export function RateLimitDialog({ open, onOpenChange, plan, retryAfter, type, hasApiKeys = false, onConfigureApiKeys }: RateLimitDialogProps) {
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

  const messages = getMessages(plan, type, hasApiKeys)
  const CtaIcon = messages.ctaIcon
  const SecondaryCtaIcon = "secondaryCtaIcon" in messages ? (messages as any).secondaryCtaIcon : null
  const secondaryCtaLabel = "secondaryCtaLabel" in messages ? (messages as any).secondaryCtaLabel : null

  const handleCta = async () => {
    if (plan === "anonymous") {
      window.location.href = "/api/auth/google"
      return
    }
    setSubscribing(true)
    try {
      const url = await createCheckoutSession("monthly")
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      setSubscribing(false)
    }
  }

  const handleConfigureKeys = () => {
    onOpenChange(false)
    onConfigureApiKeys?.()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{messages.title}</DialogTitle>
          <DialogDescription>
            {messages.description}
          </DialogDescription>
          {"note" in messages && (
            <p className="text-xs text-muted-foreground/70 mt-2 leading-tight">
              {messages.note}
            </p>
          )}
        </DialogHeader>

        {countdownActive && (
          <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
            <TimerIcon className="size-4" />
            <span>Retry available in <strong>{countdown}s</strong></span>
          </div>
        )}

        <DialogFooter className="flex flex-col sm:flex-row gap-2 sm:flex-wrap sm:justify-end">
          {secondaryCtaLabel && SecondaryCtaIcon && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleConfigureKeys}
              className="w-full sm:w-auto"
            >
              <SecondaryCtaIcon data-icon="inline-start" />
              {secondaryCtaLabel}
            </Button>
          )}
          {messages.showCtas && CtaIcon && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleCta}
              disabled={subscribing}
              className="w-full sm:w-auto"
            >
              <CtaIcon data-icon="inline-start" />
              {subscribing ? "Opening…" : messages.ctaLabel}
            </Button>
          )}
          <DialogClose render={
            <Button variant={countdownActive ? "outline" : "default"} size="sm" disabled={countdownActive} className="w-full sm:w-auto">
              <ArrowsClockwiseIcon data-icon="inline-start" />
              {messages.retryLabel}
              {countdownActive && ` (${countdown}s)`}
            </Button>
          } />
        </DialogFooter>
        {messages.showCtas && (
          <p className="text-xs text-center text-muted-foreground/60 mt-4">
            <span className="underline underline-offset-2 cursor-pointer hover:text-foreground transition-colors" onClick={() => toast("Ultra is coming soon with 10× higher AI limits, white-label PDFs, and more.")}>
              Ultra tier
            </span>{" "}coming soon with 10× higher AI limits.
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
