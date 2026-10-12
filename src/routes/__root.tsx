import { useEffect, useRef, useState, type ReactNode } from "react"
import { Outlet, createRootRoute } from "@tanstack/react-router"
import { Toaster } from "@/components/ui/sonner"
import { ErrorBoundary } from "@/components/error-boundary"
import { NotFoundPage } from "@/components/not-found"
import { OfflineBanner } from "@/components/offline-banner"
import { AuthProvider, useAuth } from "@/lib/auth"
import { isDesktop } from "@/lib/desktop-env"
import { bind } from "cuelume"
import { toast } from "sonner"
import { isAnalyticsOptedOut } from "@/lib/consent-manager"
import { DesktopIpcHandler } from "@/components/desktop-ipc-handler"
import { CommandMenuContext, useCommandMenu } from "@/components/command-menu-context"
import { queryClient } from "@/lib/query-client"
import { DeferredApplicationTools } from "@/features/site-tools/deferred-application-tools"

import { useApplicationChangeFeed } from "@/features/change-feed/use-application-change-feed"

const COMMAND_MENU_OPEN_EVENT = "underleaf:command-menu-open"

function DeferredAnalyticsProvider({ children }: { children: ReactNode }) {
  const [Provider, setProvider] = useState<React.ComponentType<{ children: ReactNode }> | null>(null)

  useEffect(() => {
    let active = true
    const load = () => {
      if (isAnalyticsOptedOut()) return
      void import("@/components/analytics-provider").then((module) => {
        if (active) setProvider(() => module.AnalyticsProvider)
      })
    }
    const idle = "requestIdleCallback" in window
      ? window.requestIdleCallback(load, { timeout: 3000 })
      : globalThis.setTimeout(load, 1500)
    window.addEventListener("underleaf:analytics-consent", load)
    return () => {
      active = false
      window.removeEventListener("underleaf:analytics-consent", load)
      if (typeof idle === "number") {
        if ("cancelIdleCallback" in window) window.cancelIdleCallback(idle)
        else globalThis.clearTimeout(idle)
      }
    }
  }, [])

  return <>{children}{Provider ? <Provider>{null}</Provider> : null}</>
}

function DeferredCommandMenuProvider({ children }: { children: ReactNode }) {
  const [Provider, setProvider] = useState<React.ComponentType<{ children: ReactNode; initialOpen?: boolean }> | null>(null)
  const [initialOpen, setInitialOpen] = useState(false)
  const [context, setContext] = useState(useCommandMenu())

  useEffect(() => {
    let active = true
    let pendingOpen = false
    let loaded = false
    let loadPromise: Promise<void> | null = null
    const load = () => {
      if (loaded || loadPromise) return
      loadPromise = import("@/components/command-menu").then((module) => {
        if (!active) return
        loaded = true
        setInitialOpen(pendingOpen)
        pendingOpen = false
        setProvider(() => module.CommandMenuProvider)
      })
    }
    const requestOpen = () => {
      // Once the provider is mounted, it owns this event. Keeping the request
      // in local state until the provider mounts avoids replaying our own
      // event and losing the original open request.
      if (loaded) {
        setInitialOpen(true)
        return
      }
      pendingOpen = true
      load()
    }
    const idle = "requestIdleCallback" in window
      ? window.requestIdleCallback(load, { timeout: 3500 })
      : globalThis.setTimeout(load, 2000)
    window.addEventListener(COMMAND_MENU_OPEN_EVENT, requestOpen)
    return () => {
      active = false
      window.removeEventListener(COMMAND_MENU_OPEN_EVENT, requestOpen)
      if (typeof idle === "number") {
        if ("cancelIdleCallback" in window) window.cancelIdleCallback(idle)
        else globalThis.clearTimeout(idle)
      }
    }
  }, [])

  return <CommandMenuContext value={context}>
    {children}
    {Provider ? <Provider initialOpen={initialOpen}><CommandMenuBridge onChange={setContext} /></Provider> : null}
  </CommandMenuContext>
}

function CommandMenuBridge({ onChange }: { onChange: (value: React.ContextType<typeof CommandMenuContext>) => void }) {
  const context = useCommandMenu()
  useEffect(() => onChange(context), [context.open, context.setOpen, context.registerCommands, onChange])
  return null
}

function CheckoutHandler() {
  useApplicationChangeFeed()
  const { refreshUser } = useAuth()
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    let active = true
    const params = new URLSearchParams(window.location.search)
    const status = params.get("checkout")

    if (status === "success") {
      toast.success("Welcome to Premium! Your 7-day trial has started.")

      // Poll for up to 30s until the webhook has updated the user's plan
      let attempts = 0
      const maxAttempts = 15
      const poll = () => {
        if (!active) return
        attempts++
        refreshUser().then((u) => {
          if (!active) return
          if (u?.plan === "premium") {
            void queryClient.invalidateQueries({ queryKey: ["subscription"] })
            const url = new URL(window.location.href)
            url.searchParams.delete("checkout")
            window.history.replaceState({}, "", url.toString())
          } else if (attempts < maxAttempts) {
            pollTimerRef.current = setTimeout(poll, 2000)
          } else {
            void queryClient.invalidateQueries({ queryKey: ["subscription"] })
            const url = new URL(window.location.href)
            url.searchParams.delete("checkout")
            window.history.replaceState({}, "", url.toString())
            toast.info("Plan update is processing. Your account will be upgraded shortly.")
          }
        }).catch(() => {
          if (!active) return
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
      active = false
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current)
    }
  }, [refreshUser])

  return null
}

function RootLayout() {
  useEffect(() => {
    bind()
    if (isDesktop()) {
      document.documentElement.dataset.desktop = ""
    }
  }, [])

  return (
    <ErrorBoundary>
      <AuthProvider>
        <DeferredAnalyticsProvider>
          <div className="min-h-screen bg-background text-foreground antialiased mac:bg-transparent mac:dark:bg-transparent">
            <OfflineBanner />
            <DeferredCommandMenuProvider>
              <DeferredApplicationTools />
              <Outlet />
            </DeferredCommandMenuProvider>
            <CheckoutHandler />
            <DesktopIpcHandler />
          </div>
        </DeferredAnalyticsProvider>
        <Toaster />
      </AuthProvider>
    </ErrorBoundary>
  )
}

export const Route = createRootRoute({
  notFoundComponent: NotFoundPage,
  component: RootLayout,
})
