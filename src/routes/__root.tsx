import { useEffect } from "react"
import { Outlet, createRootRoute } from "@tanstack/react-router"
import { Toaster } from "@/components/ui/sonner"
import { ErrorBoundary } from "@/components/error-boundary"
import { OfflineBanner } from "@/components/offline-banner"
import { AuthProvider } from "@/lib/auth"
import { isTauri } from "@/lib/is-tauri"
import { bind } from "cuelume"

export const Route = createRootRoute({
  component: () => {
    useEffect(() => {
      bind()
      if (isTauri()) {
        document.documentElement.dataset.tauri = ""
      }
    }, [])

    return (
      <ErrorBoundary>
        <AuthProvider>
          <div className="min-h-screen bg-background text-foreground antialiased">
            <OfflineBanner />
            <Outlet />
          </div>
          <Toaster />
        </AuthProvider>
      </ErrorBoundary>
    )
  },
})
