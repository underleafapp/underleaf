import { useState, useEffect, useRef } from "react"
import { TimerIcon, SparkleIcon, ArrowsClockwiseIcon } from "@phosphor-icons/react"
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
  type: "budget" | "model" | "both_models"
  reason?: "high_demand" | "user_limit_free" | "user_limit_premium" | "premium_required"
}

function formatDuration(seconds: number): string {
  if (seconds >= 86400) {
    const days = Math.floor(seconds / 86400)
    const hours = Math.floor((seconds % 86400) / 3600)
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`
  }
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  }
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${seconds}s`
}

function getMessages(plan: string, type: string, reason?: string) {
  if (type === "budget") {
    if (reason === "premium_required") {
      return {
        title: "Premium Feature",
        description: "This AI feature requires a Premium plan. Upgrade to access advanced AI models.",
        retryLabel: "Close",
        showCtas: true,
        ctaLabel: "Upgrade to Premium",
        ctaIcon: SparkleIcon,
      }
    }
    if (reason === "user_limit_free") {
      return {
        title: "Daily AI Limit Reached",
        description: "You've reached today's AI limit. Upgrade to Premium for more usage, or try again after the limit resets.",
        retryLabel: "Try again",
        showCtas: true,
        ctaLabel: "Upgrade to Premium",
        ctaIcon: SparkleIcon,
      }
    }
    if (reason === "user_limit_premium") {
      return {
        title: "AI Limit Reached",
        description: "You've reached your Premium AI limit. Daily usage resets at midnight; the weekly limit resets on Monday.",
        retryLabel: "Try again",
        showCtas: false,
      }
    }
    return {
      title: "AI Temporarily Unavailable",
      description: "AI is unavailable for today because of high usage. Please try again later.",
      retryLabel: "Try again",
      showCtas: false,
    }
  }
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
      description: "You've hit the request limit. Start a free trial for higher limits, or try again after the limit resets.",
      retryLabel: "Retry",
      showCtas: true,
      ctaLabel: "Start free trial",
      ctaIcon: SparkleIcon,
    }
  }
  return {
    title: "Rate Limit Reached",
    description: "You've hit the request limit. Please try again after the limit resets.",
    retryLabel: "Retry",
    showCtas: false,
  }
}

export function RateLimitDialog({ open, onOpenChange, plan, retryAfter, type, reason }: RateLimitDialogProps) {
  const [countdown, setCountdown] = useState(retryAfter ?? 0)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [subscribing, setSubscribing] = useState(false)
  const countdownActive = countdown > 0

  useEffect(() => {
    setCountdown(retryAfter ?? 0)
  }, [retryAfter, open])

  useEffect(() => {
    if (countdown <= 0) return

    const id = setInterval(() => {
      setCountdown((prev) => prev - 1)
    }, 1000)
    intervalRef.current = id

    return () => {
      clearInterval(id)
      intervalRef.current = null
    }
  }, [countdown > 0])

  const messages = getMessages(plan, type, reason)
  const CtaIcon = messages.ctaIcon

  const handleCta = async () => {
    setSubscribing(true)
    try {
      const url = await createCheckoutSession("monthly")
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      setSubscribing(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{messages.title}</DialogTitle>
          <DialogDescription>
            {messages.description}
          </DialogDescription>
          {"note" in (messages as any) && (
            <p className="text-xs text-muted-foreground/70 mt-2 leading-tight">
              {(messages as any).note}
            </p>
          )}
        </DialogHeader>

        {countdownActive && (
          <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
            <TimerIcon className="size-4" />
            <span>Retry available in <strong>{formatDuration(countdown)}</strong></span>
          </div>
        )}

        <DialogFooter className="flex flex-col sm:flex-row gap-2 sm:flex-wrap sm:justify-end">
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
              {countdownActive && ` (${formatDuration(countdown)})`}
            </Button>
          } />
        </DialogFooter>
        {messages.showCtas && (
          <p className="text-xs text-center text-muted-foreground/60 mt-4">
            <span className="underline underline-offset-2 cursor-pointer hover:text-foreground transition-colors" onClick={() => toast("Ultra is coming soon with maximum AI limits and more.")}>
              Ultra tier
            </span>{" "}coming soon with maximum AI limits.
          </p>
        )}
      </DialogContent>
      </Dialog>
  )
}
