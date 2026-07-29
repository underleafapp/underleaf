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
import "@/lib/pdfjs-setup"
import "./index.css"

// Auto-reload on stale Vite bundle hashes after deployment.
// Uses a cache-busting query param to bypass Cloudflare edge cache,
// and a session guard to prevent infinite refresh loops.
window.addEventListener("vite:preloadError", () => {
  const key = "underleaf_stale_reload"
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, "1")
    window.location.href =
      window.location.pathname + window.location.search + "?_t=" + Date.now()
  }
})

window.addEventListener("error", (event) => {
  if (
    event.message?.includes("is not a valid JavaScript MIME type") ||
    event.message?.includes("dynamically import")
  ) {
    const key = "underleaf_stale_reload"
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1")
      window.location.reload()
    }
  }
})

if (!isAnalyticsOptedOut()) {
  initSentry()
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
