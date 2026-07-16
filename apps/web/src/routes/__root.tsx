import { Outlet, createRootRoute } from "@tanstack/react-router"
import { Toaster } from "@/components/ui/sonner"
import { ModeToggle } from "@/components/mode-toggle"

export const Route = createRootRoute({
  component: () => (
    <>
      <div className="min-h-screen bg-background text-foreground antialiased">
        <div className="fixed top-4 right-4 z-50">
          <ModeToggle />
        </div>
        <Outlet />
      </div>
      <Toaster />
    </>
  ),
})
