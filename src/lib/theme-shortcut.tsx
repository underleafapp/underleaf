import { useRef } from "react"
import { useTheme } from "@/lib/theme-provider"
import { useEventListener } from "usehooks-ts"

const THEME_CYCLE: Array<"light" | "dark" | "system"> = ["light", "dark", "system"]

export function ThemeShortcut() {
  const { theme, setTheme } = useTheme()
  const documentRef = useRef(document)

  function handleKeyDown(e: KeyboardEvent) {
    // ⌘⌥D / Ctrl+Alt+D. Matches on e.code because Option swaps e.key to a
    // symbol on macOS (⌥⌘D → "∂"), which would break key-based matching.
    if (e.code !== "KeyD") return
    if (!(e.metaKey || e.ctrlKey)) return
    if (!e.altKey || e.shiftKey) return
    e.preventDefault()
    const idx = THEME_CYCLE.indexOf(theme)
    setTheme(THEME_CYCLE[(idx + 1) % THEME_CYCLE.length])
  }

  useEventListener("keydown", handleKeyDown, documentRef)

  return null
}
