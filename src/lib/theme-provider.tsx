import { useCanvasHost } from './canvas-host'
import { useEffect, type ReactNode } from "react"
import { useThemeStore } from "./theme-store"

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
  const local = useThemeStore((s) => s.theme)
  const theme = useCanvasHost(s => s.host?.theme) ?? local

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

  return <>{children}</>
}

export function useTheme(): ThemeProviderState {
  const local = useThemeStore((s) => s.theme)
  const theme = useCanvasHost(s => s.host?.theme) ?? local
  const setTheme = useThemeStore((s) => s.setTheme)
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme)
  return { theme, setTheme, resolvedTheme: theme === "system" ? resolvedTheme : theme }
}
