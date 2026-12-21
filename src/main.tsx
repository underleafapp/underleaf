import "@/lib/served-app-install"
import { lazy, StrictMode, Suspense } from "react"
import { createRoot } from "react-dom/client"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import { routeTree } from "./routeTree.gen"
import { ThemeProvider } from "@/lib/theme-provider"
import { ThemeShortcut } from "@/lib/theme-shortcut"
import { installGlobalErrorHandlers } from "@/lib/report-error"
import { staleReloadGuard } from "@/lib/stale-bundle-guard"
import { prefersReducedMotion } from "@/lib/layout-transition"
import { installDesktopAppChrome } from "@/lib/desktop-app"
import { installWindowLook } from "@/lib/window-look"
import "./index.css"

function markShellPerformance(name: string): void {
  try {
    performance.mark(name)
  } catch {
    // Startup instrumentation must never affect the product path.
  }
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

installGlobalErrorHandlers()
installDesktopAppChrome()
installWindowLook()
const startMeasureCleanup = () => {
  // Preview revisions can be frequent; clear their measures once recorded so
  // the Performance Timeline does not grow for a whole editing session.
  void import("@/lib/performance").then(({ observePerformanceMeasures }) => {
    observePerformanceMeasures(() => {})
  })
}
if ("requestIdleCallback" in window) {
  window.requestIdleCallback(startMeasureCleanup, { timeout: 3000 })
} else {
  globalThis.setTimeout(startMeasureCleanup, 1500)
}


// Crossfade between pages, never on search-param or hash updates (typing
// in a URL-backed field), and never on the first load: there is no page to
// fade from, and a slow first load makes the browser abort the transition
// with a TimeoutError. Browsers without view-transition types would
// crossfade every navigation, so they get none.
const supportsViewTransitionTypes = typeof CSS !== "undefined"
  && typeof CSS.supports === "function"
  && CSS.supports("selector(:active-view-transition-type(a))")

const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultViewTransition: supportsViewTransitionTypes
    ? { types: ({ fromLocation, pathChanged }) => (fromLocation && pathChanged && !prefersReducedMotion() ? ["page"] : false) }
    : false,
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

// Keep development specimens and their imports out of the shipped route tree.
const Playground = import.meta.env.DEV && window.location.pathname === "/design"
  ? lazy(() => import("./features/design/playground"))
  : null

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {Playground ? <Suspense fallback={null}><Playground /></Suspense> : <ThemeProvider>
      <RouterProvider router={router} />
      <ThemeShortcut />
    </ThemeProvider>}
  </StrictMode>
)

markShellPerformance("underleaf.app-mounted")
window.requestAnimationFrame(() => markShellPerformance("underleaf.shell-ready"))
