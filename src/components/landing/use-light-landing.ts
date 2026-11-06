import { useEffect } from "react"
import { useThemeStore } from "@/lib/theme-store"

/**
 * The landing page is designed for light mode only. While it is mounted, keep
 * the `dark` class off the document (the theme provider may add it back on a
 * system change), then restore the user's theme when they leave.
 */
export function useLightLanding(): void {
  useEffect(() => {
    const root = document.documentElement
    const clear = () => {
      if (root.classList.contains("dark")) root.classList.remove("dark")
    }
    clear()
    const observer = new MutationObserver(clear)
    observer.observe(root, { attributes: true, attributeFilter: ["class"] })
    return () => {
      observer.disconnect()
      root.classList.toggle("dark", useThemeStore.getState().resolvedTheme === "dark")
    }
  }, [])
}
