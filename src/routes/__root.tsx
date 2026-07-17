import { useEffect } from "react"
import { Outlet, createRootRoute } from "@tanstack/react-router"
import { Toaster } from "@/components/ui/sonner"
import { ErrorBoundary } from "@/components/error-boundary"
import { OfflineBanner } from "@/components/offline-banner"
import { isTauri } from "@/lib/is-tauri"

export const Route = createRootRoute({
  component: () => {
    useEffect(() => {
      if (isTauri()) {
        document.documentElement.dataset.tauri = ""
      }
    }, [])

    return (
      <ErrorBoundary>
        <div className="min-h-screen bg-background text-foreground antialiased">

          <OfflineBanner />
          <Outlet />
        </div>
        <Toaster />
      </ErrorBoundary>
    )
  },
})
