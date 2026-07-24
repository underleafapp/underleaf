import { useEffect } from "react"
import { useTheme } from "@/lib/theme-provider"

const THEME_CYCLE: Array<"light" | "dark" | "system"> = ["light", "dark", "system"]

export function ThemeShortcut() {
  const { theme, setTheme } = useTheme()

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "d" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const tag = (e.target as HTMLElement).tagName
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return
      if ((e.target as HTMLElement).isContentEditable) return
      e.preventDefault()
      const idx = THEME_CYCLE.indexOf(theme)
      setTheme(THEME_CYCLE[(idx + 1) % THEME_CYCLE.length])
    }
    document.addEventListener("keydown", handleKeyDown)
    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [theme, setTheme])

  return null
}