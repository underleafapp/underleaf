import { useSyncExternalStore } from "react"

/**
 * The app's accent: the caret, selection, focus rings, the highlighted row of a menu and the main
 * button. Chosen in Settings > General and kept in `localStorage` (`underleaf-accent`), which every
 * window of the app shares; `index.html` applies it before the first paint. The colors themselves
 * are `html[data-accent=…]` rules in `src/index.css`. A document's own accent is a separate setting.
 */
export const ACCENTS = [
  // The system's accent (macOS, Windows, and Linux through its desktop portal), `--os-accent` on <html>.
  { id: "system", label: "System", swatch: "linear-gradient(135deg, var(--os-accent, oklch(0.58 0.19 255)) 50%, color-mix(in oklab, var(--os-accent, oklch(0.58 0.19 255)) 35%, white) 50%)" },
  { id: "orange", label: "Orange", swatch: "oklch(0.64 0.19 45)" },
  { id: "red", label: "Red", swatch: "oklch(0.6 0.2 25)" },
  { id: "pink", label: "Pink", swatch: "oklch(0.62 0.2 355)" },
  { id: "purple", label: "Purple", swatch: "oklch(0.56 0.2 300)" },
  { id: "blue", label: "Blue", swatch: "oklch(0.58 0.19 255)" },
  { id: "teal", label: "Teal", swatch: "oklch(0.6 0.11 200)" },
  { id: "green", label: "Green", swatch: "oklch(0.6 0.15 150)" },
  { id: "graphite", label: "Graphite", swatch: "oklch(0.5 0 0)" },
] as const

export type AccentId = (typeof ACCENTS)[number]["id"]

const KEY = "underleaf-accent"
/**
 * The app follows the person's system accent until they choose another; the website keeps its orange.
 * `__UNDERLEAF_APP__` is set by the app's preload before any page script runs (as `index.html` checks too).
 */
const DEFAULT: AccentId = typeof window !== "undefined" && (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ ? "system" : "orange"
const listeners = new Set<() => void>()

function isAccent(value: unknown): value is AccentId {
  return ACCENTS.some((accent) => accent.id === value)
}

export function readAccent(): AccentId {
  try {
    const stored = localStorage.getItem(KEY)
    return isAccent(stored) ? stored : DEFAULT
  } catch {
    return DEFAULT
  }
}

function apply(accent: AccentId): void {
  if (typeof document === "undefined") return
  // Orange is the stylesheet's own color, with no attribute.
  if (accent === "orange") delete document.documentElement.dataset.accent
  else document.documentElement.dataset.accent = accent
}

export function setAccent(accent: AccentId): void {
  try {
    localStorage.setItem(KEY, accent)
  } catch {
    // kept for this window only
  }
  apply(accent)
  for (const listener of listeners) listener()
}

// Another window chose an accent.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY) return
    apply(readAccent())
    for (const listener of listeners) listener()
  })
}

export function useAccent(): AccentId {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    readAccent,
    () => DEFAULT,
  )
}
