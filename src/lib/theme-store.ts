import { create } from "zustand"
import { persist } from "zustand/middleware"
import { Analytics } from "@/lib/analytics"

export type Theme = "light" | "dark" | "system"

interface ThemeState {
  theme: Theme
  resolvedTheme: "light" | "dark"
  setTheme: (theme: Theme) => void
}

function getSystemTheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light"
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function applyTheme(resolvedTheme: "light" | "dark") {
  if (typeof document === "undefined") return
  document.documentElement.classList.toggle("dark", resolvedTheme === "dark")
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: "system",
      resolvedTheme: getSystemTheme(),

      setTheme: (theme: Theme) => {
        const resolvedTheme = theme === "system" ? getSystemTheme() : theme
        applyTheme(resolvedTheme)
        Analytics.themeChanged(theme)
        set({ theme, resolvedTheme })
      },
    }),
    {
      name: "theme",
      partialize: (state) => ({ theme: state.theme }),
      merge: (persisted, current) => {
        const persistedTheme = (persisted as { theme?: unknown } | undefined)?.theme
        const theme: Theme = persistedTheme === "light" || persistedTheme === "dark" || persistedTheme === "system"
          ? persistedTheme
          : current.theme
        const resolvedTheme = theme === "system" ? getSystemTheme() : theme
        return { ...current, ...(persisted as object), theme, resolvedTheme }
      },
    }
  )
)

const mediaQuery = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null
if (mediaQuery) {
  mediaQuery.addEventListener("change", () => {
    const { theme } = useThemeStore.getState()
    if (theme === "system") {
      const resolvedTheme = getSystemTheme()
      applyTheme(resolvedTheme)
      useThemeStore.setState({ resolvedTheme })
    }
  })
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== "theme" || !event.newValue) return
    try {
      const parsed = JSON.parse(event.newValue) as { state?: { theme?: unknown } }
      const raw = parsed?.state?.theme
      if (raw !== "light" && raw !== "dark" && raw !== "system") return
      const resolvedTheme = raw === "system" ? getSystemTheme() : raw
      applyTheme(resolvedTheme)
      useThemeStore.setState({ theme: raw, resolvedTheme })
    } catch {
      // Ignore malformed storage entries.
    }
  })
}
