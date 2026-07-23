import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { Analytics } from "@/lib/analytics"

type Theme = "light" | "dark" | "system"

type ThemeProviderProps = {
  children: ReactNode
  defaultTheme?: Theme
  storageKey?: string
}

type ThemeProviderState = {
  theme: Theme
  setTheme: (theme: Theme) => void
  resolvedTheme: "light" | "dark"
}

const ThemeProviderContext = createContext<ThemeProviderState | undefined>(undefined)

export function ThemeProvider({
  children,
  defaultTheme = "system",
  storageKey = "theme",
}: ThemeProviderProps) {
  const [theme, setThemeState] = useState<Theme>(() =>
    (typeof localStorage !== "undefined" ? (localStorage.getItem(storageKey) as Theme) : null) ?? defaultTheme
  )

  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light")

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)")

    const update = () => {
      const isDark = theme === "dark" || (theme === "system" && mediaQuery.matches)
      setResolvedTheme(isDark ? "dark" : "light")
      document.documentElement.classList.toggle("dark", isDark)
    }

    update()

    if (theme === "system") {
      mediaQuery.addEventListener("change", update)
      return () => mediaQuery.removeEventListener("change", update)
    }
  }, [theme])

  const setTheme = (newTheme: Theme) => {
    localStorage.setItem(storageKey, newTheme)
    setThemeState(newTheme)
    Analytics.themeChanged(newTheme)
  }

  return (
    <ThemeProviderContext value={{ theme, setTheme, resolvedTheme }}>
      {children}
    </ThemeProviderContext>
  )
}

export function useTheme() {
  const context = useContext(ThemeProviderContext)
  if (!context) throw new Error("useTheme must be used within a ThemeProvider")
  return context
}
