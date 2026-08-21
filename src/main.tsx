import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import { IconContext } from "@phosphor-icons/react"
import { routeTree } from "./routeTree.gen"
import { ThemeProvider } from "@/lib/theme-provider"
import { ThemeShortcut } from "@/lib/theme-shortcut"
import { installGlobalErrorHandlers } from "@/lib/report-error"
import { reportWebVitals } from "@/lib/web-vitals"
import { initSentry } from "@/lib/sentry"
import { isAnalyticsOptedOut } from "@/lib/consent-manager"
import { staleReloadGuard } from "@/lib/stale-bundle-guard"
import { isDesktop, isMacOS } from "@/lib/desktop-env"
import { markNewSignupPending } from "@/lib/onboarding"
import "./index.css"

// Capture this before route guards can redirect the OAuth callback away from
// the landing page. The editor consumes it after the onboarding tour ends.
if (new URLSearchParams(window.location.search).has("is_new")) {
  markNewSignupPending()
}

if (isDesktop()) {
  document.documentElement.classList.add("desktop")
  if (isMacOS()) {
    document.documentElement.classList.add("mac")
  }
}

// Auto-reload on stale Vite bundle hashes after deployment.
// Uses a cache-busting query param to bypass Cloudflare edge cache,
// and a session guard to prevent infinite refresh loops.
window.addEventListener("vite:preloadError", () => {
  if (staleReloadGuard()) {
    window.location.href =
      window.location.pathname + window.location.search + "?_t=" + Date.now()
  }
})

window.addEventListener("error", (event) => {
  if (
    event.message?.includes("is not a valid JavaScript MIME type") ||
    event.message?.includes("dynamically import")
  ) {
    if (staleReloadGuard()) {
      window.location.reload()
    }
  }
})

initSentry()
if (!isAnalyticsOptedOut()) {
  reportWebVitals()
}
installGlobalErrorHandlers()

const queryClient = new QueryClient()

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <IconContext.Provider value={{ weight: isMacOS() ? "regular" : "duotone" }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <ThemeShortcut />
        </ThemeProvider>
      </QueryClientProvider>
    </IconContext.Provider>
  </StrictMode>
)
