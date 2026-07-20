import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import { routeTree } from "./routeTree.gen"
import { ThemeProvider } from "@/lib/theme-provider"
import { installGlobalErrorHandlers } from "@/lib/report-error"
import { reportWebVitals } from "@/lib/web-vitals"
import "./index.css"

// Auto-reload on stale Vite bundle hashes or dynamic import MIME errors after deployment
window.addEventListener("vite:preloadError", () => {
  window.location.reload()
})

window.addEventListener("error", (event) => {
  if (
    event.message?.includes("is not a valid JavaScript MIME type") ||
    event.message?.includes("dynamically imported module")
  ) {
    const key = "underleaf_stale_reload"
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1")
      window.location.reload()
    }
  }
})

installGlobalErrorHandlers()
reportWebVitals()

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
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RouterProvider router={router} />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>
)
