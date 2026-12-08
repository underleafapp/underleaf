import { lazy, Suspense, useEffect, useState, type ReactNode } from "react"
import { Outlet, createRootRoute } from "@tanstack/react-router"
import { MotionConfig } from "motion/react"
import { Toaster } from "@/components/ui/sonner"
import { ErrorBoundary } from "@/components/error-boundary"
import { NotFoundPage } from "@/components/not-found"
import { bind } from "cuelume"
import { isAnalyticsOptedOut } from "@/lib/consent-manager"
import { CommandMenuContext, useCommandMenu } from "@/components/command-menu-context"

import { installSettingsShortcut, useSettingsStore } from "@/features/settings/settings-store"
import { isLocalMode as isLocalApp } from "@/lib/product-mode"
import { installEscapeClosesOverlay } from "@/features/shortcuts/escape-closes-overlay"

const SettingsDialog = lazy(() => import("@/features/settings/settings-dialog").then((module) => ({ default: module.SettingsDialog })))

/** Settings (Cmd+,) exist in the app served by `underleaf open`, not on the public site. */
function SettingsHost() {
  const local = isLocalApp()
  const opened = useSettingsStore((state) => state.open)
  const [everOpened, setEverOpened] = useState(false)
  useEffect(() => { if (opened) setEverOpened(true) }, [opened])
  useEffect(() => (local ? installSettingsShortcut() : undefined), [local])
  useEffect(() => installEscapeClosesOverlay(), [])
  if (!local || !everOpened) return null
  return <Suspense fallback={null}><SettingsDialog /></Suspense>
}

const COMMAND_MENU_OPEN_EVENT = "underleaf:command-menu-open"

function DeferredAnalyticsProvider({ children }: { children: ReactNode }) {
  const [Provider, setProvider] = useState<React.ComponentType<{ children: ReactNode }> | null>(null)
  const [optedOut, setOptedOut] = useState(isAnalyticsOptedOut)

  useEffect(() => {
    let active = true
    let previousOptedOut = isAnalyticsOptedOut()
    const load = () => {
      if (isAnalyticsOptedOut()) return
      void import("@/components/analytics-provider").then((module) => {
        if (active) setProvider(() => module.AnalyticsProvider)
      })
      void import("@/lib/sentry").then(({ initSentry }) => {
        if (active) initSentry()
      })
    }
    const onConsentChange = () => {
      const nextOptedOut = isAnalyticsOptedOut()
      setOptedOut(nextOptedOut)
      if (nextOptedOut === previousOptedOut) return
      previousOptedOut = nextOptedOut
      void import("@/lib/analytics").then(({ setAnalyticsCapturing }) => setAnalyticsCapturing(!nextOptedOut))
      void import("@/lib/sentry").then(({ syncSentryConsent }) => syncSentryConsent())
      if (!nextOptedOut) load()
    }
    const idle = "requestIdleCallback" in window
      ? window.requestIdleCallback(load, { timeout: 3000 })
      : globalThis.setTimeout(load, 1500)
    window.addEventListener("underleaf:analytics-consent", onConsentChange)
    return () => {
      active = false
      window.removeEventListener("underleaf:analytics-consent", onConsentChange)
      if (typeof idle === "number") {
        if ("cancelIdleCallback" in window) window.cancelIdleCallback(idle)
        else globalThis.clearTimeout(idle)
      }
    }
  }, [])

  return <>{children}{!optedOut && Provider ? <Provider>{null}</Provider> : null}</>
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

function RootLayout() {
  useEffect(() => {
    bind()
  }, [])

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <DeferredAnalyticsProvider>
          <div data-app-root className="min-h-screen bg-background text-foreground antialiased">
            <DeferredCommandMenuProvider>
              <Outlet />
            </DeferredCommandMenuProvider>
          </div>
        </DeferredAnalyticsProvider>
        <SettingsHost />
        <Toaster />
      </ErrorBoundary>
    </MotionConfig>
  )
}

export const Route = createRootRoute({
  notFoundComponent: NotFoundPage,
  component: RootLayout,
})
