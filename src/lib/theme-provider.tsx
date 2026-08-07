import { useEffect, type ReactNode } from "react"
import { useThemeStore } from "./theme-store"
import { isDesktop, isMacOS } from "./desktop-env"
import { invoke } from "./desktop-bridge"
import { logger } from "./client-logger"

type Theme = "light" | "dark" | "system"

type ThemeProviderProps = {
  children: ReactNode
}

type ThemeProviderState = {
  theme: Theme
  setTheme: (theme: Theme) => void
  resolvedTheme: "light" | "dark"
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const theme = useThemeStore((s) => s.theme)

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)")

    const update = () => {
      const resolvedTheme = theme === "system"
        ? (mediaQuery.matches ? "dark" : "light")
        : theme
      document.documentElement.classList.toggle("dark", resolvedTheme === "dark")
    }

    update()

    if (theme === "system") {
      mediaQuery.addEventListener("change", update)
      return () => mediaQuery.removeEventListener("change", update)
    }
  }, [theme])

  useEffect(() => {
    if (!isDesktop()) return
    // Sync the in-app theme to the native window material/menus so they match
    // even when the user overrides the system appearance.
    invoke("set_native_theme", { theme }).catch((err: unknown) => {
      logger.warn(`[theme-provider] native theme sync failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }, [theme])

  useEffect(() => {
    if (!isMacOS()) return
    // Mirror the user's system accent color into --mac-accent so sidebar
    // selection matches Finder/Notes/etc. Refetched on theme change since
    // macOS exposes no event for accent changes.
    invoke<string>("get_accent_color")
      .then((accent) => {
        document.documentElement.style.setProperty("--mac-accent", accent)
      })
      .catch((err: unknown) => {
        logger.warn(`[theme-provider] accent color sync failed: ${err instanceof Error ? err.message : String(err)}`)
      })
  }, [theme])

  return <>{children}</>
}

export function useTheme(): ThemeProviderState {
  const theme = useThemeStore((s) => s.theme)
  const setTheme = useThemeStore((s) => s.setTheme)
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme)
  return { theme, setTheme, resolvedTheme }
}
