import { Outlet, createRootRoute } from "@tanstack/react-router"
import { Toaster } from "@/components/ui/sonner"
import { ErrorBoundary } from "@/components/error-boundary"
import { OfflineBanner } from "@/components/offline-banner"

export const Route = createRootRoute({
  component: () => (
    <ErrorBoundary>
      <div className="min-h-screen bg-background text-foreground antialiased">
        <OfflineBanner />
        <Outlet />
      </div>
      <Toaster />
    </ErrorBoundary>
  ),
})
