import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClientProvider } from "@tanstack/react-query"
import { queryClient } from "@/lib/query-client"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import { IconContext } from "@phosphor-icons/react"
import { routeTree } from "./routeTree.gen"
import { ThemeProvider } from "@/lib/theme-provider"
import { ThemeShortcut } from "@/lib/theme-shortcut"
import { installGlobalErrorHandlers } from "@/lib/report-error"
import { isAnalyticsOptedOut } from "@/lib/consent-manager"
import { staleReloadGuard } from "@/lib/stale-bundle-guard"
import { markNewSignupPending } from "@/lib/onboarding"
import { prefersReducedMotion } from "@/lib/layout-transition"
import "./index.css"

function markShellPerformance(name: string): void {
  try {
    performance.mark(name)
  } catch {
    // Startup instrumentation must never affect the product path.
  }
}

// Capture this before route guards can redirect the OAuth callback away from
// the landing page. The editor consumes it after the onboarding tour ends.
if (new URLSearchParams(window.location.search).has("is_new")) {
  markNewSignupPending()
}

// Auto-reload on stale Vite bundle hashes after deployment.
// Uses a cache-busting query param to bypass Cloudflare edge cache,
// and a session guard to prevent infinite refresh loops.
window.addEventListener("vite:preloadError", () => {
  if (staleReloadGuard()) {
    const url = new URL(window.location.href)
    url.searchParams.set("_t", String(Date.now()))
    window.location.href = url.toString()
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

if (!isAnalyticsOptedOut()) {
  const startTelemetry = () => {
    void import("@/lib/web-vitals").then(({ reportWebVitals }) => reportWebVitals())
  }
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(startTelemetry, { timeout: 2500 })
  } else {
    globalThis.setTimeout(startTelemetry, 1000)
  }
}
installGlobalErrorHandlers()
const startLongTaskObserver = () => {
  void import("@/lib/performance").then(({ observeLongTasks, observePerformanceMeasures, reportPerformanceMetric }) => {
    // Keep field measurements inexpensive and free of document content. A
    // session-level sample also prevents a pathological document from turning
    // into a telemetry flood.
    const sampled = Math.random() < 0.1
    observeLongTasks((durationMs) => {
      try {
        performance.mark("underleaf.long-task", { detail: { durationMs: Math.round(durationMs) } })
      } catch {
        // Startup instrumentation must never affect the product path.
      }
      if (sampled) reportPerformanceMetric("underleaf.long-task", durationMs)
    })
    observePerformanceMeasures((name, durationMs) => {
      if (sampled) reportPerformanceMetric(name, durationMs)
    })
  })
}
if ("requestIdleCallback" in window) {
  window.requestIdleCallback(startLongTaskObserver, { timeout: 3000 })
} else {
  globalThis.setTimeout(startLongTaskObserver, 1500)
}


// Crossfade between pages, never on search-param or hash updates (draft
// switches, filters, typing in a URL-backed field). Browsers without
// view-transition types would crossfade every navigation, so they get none.
const supportsViewTransitionTypes = typeof CSS !== "undefined"
  && typeof CSS.supports === "function"
  && CSS.supports("selector(:active-view-transition-type(a))")

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  defaultViewTransition: supportsViewTransitionTypes
    ? { types: ({ pathChanged }) => (pathChanged && !prefersReducedMotion() ? ["page"] : false) }
    : false,
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <IconContext.Provider value={{ weight: "duotone" }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <ThemeShortcut />
        </ThemeProvider>
      </QueryClientProvider>
    </IconContext.Provider>
  </StrictMode>
)

markShellPerformance("underleaf.app-mounted")
window.requestAnimationFrame(() => markShellPerformance("underleaf.shell-ready"))
