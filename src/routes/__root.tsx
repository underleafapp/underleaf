import { useEffect, useRef } from "react"
import { Outlet, createRootRoute } from "@tanstack/react-router"
import { Toaster } from "@/components/ui/sonner"
import { ErrorBoundary } from "@/components/error-boundary"
import { NotFoundPage } from "@/components/not-found"
import { OfflineBanner } from "@/components/offline-banner"
import { AuthProvider, useAuth } from "@/lib/auth"
import { AnalyticsProvider } from "@/components/analytics-provider"
import { PrivacyConsentDialog } from "@/components/privacy-consent-dialog"
import { CookieNotice } from "@/components/cookie-notice"
import { CommandMenuProvider } from "@/components/command-menu"
import { isTauri } from "@/lib/is-tauri"
import { bind } from "cuelume"
import { toast } from "sonner"

function CheckoutHandler() {
  const { refreshUser } = useAuth()
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const status = params.get("checkout")

    if (status === "success") {
      toast.success("Welcome to Premium! Your 7-day trial has started.")

      // Poll for up to 30s until the webhook has updated the user's plan
      let attempts = 0
      const maxAttempts = 15
      const poll = () => {
        attempts++
        refreshUser().then((u) => {
          if (u?.plan === "premium") {
            const url = new URL(window.location.href)
            url.searchParams.delete("checkout")
            window.history.replaceState({}, "", url.toString())
          } else if (attempts < maxAttempts) {
            pollTimerRef.current = setTimeout(poll, 2000)
          } else {
            const url = new URL(window.location.href)
            url.searchParams.delete("checkout")
            window.history.replaceState({}, "", url.toString())
            toast.info("Plan update is processing — your account will be upgraded shortly.")
          }
        }).catch(() => {
          const url = new URL(window.location.href)
          url.searchParams.delete("checkout")
          window.history.replaceState({}, "", url.toString())
        })
      }
      poll()
    } else if (status === "cancelled") {
      toast.info("Trial cancelled. You can try again anytime.")
      const url = new URL(window.location.href)
      url.searchParams.delete("checkout")
      window.history.replaceState({}, "", url.toString())
    }

    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current)
    }
  }, [refreshUser])

  return null
}

function RootLayout() {
  useEffect(() => {
    bind()
    if (isTauri()) {
      document.documentElement.dataset.tauri = ""
    }
  }, [])

  return (
    <ErrorBoundary>
      <AuthProvider>
        <AnalyticsProvider>
          <div className="min-h-screen bg-background text-foreground antialiased">
            <OfflineBanner />
            <CookieNotice />
            <CommandMenuProvider>
              <Outlet />
            </CommandMenuProvider>
            <CheckoutHandler />
            <PrivacyConsentDialog />
          </div>
        </AnalyticsProvider>
        <Toaster />
      </AuthProvider>
    </ErrorBoundary>
  )
}

export const Route = createRootRoute({
  notFoundComponent: NotFoundPage,
  component: RootLayout,
})
