import { describe, it, expect, beforeEach, vi } from "vitest"
import { useThemeStore } from "./theme-store"

const { media } = vi.hoisted(() => {
  const listeners: Array<(event: { matches: boolean }) => void> = []
  let prefersDark = false
  Object.defineProperty(window, "matchMedia", {
    value: vi.fn(() => ({
      matches: prefersDark,
      media: "(prefers-color-scheme: dark)",
      onchange: null,
      addEventListener: (_type: string, cb: (e: { matches: boolean }) => void) => listeners.push(cb),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
    configurable: true,
  })
  return { media: { listeners, setPrefersDark: (v: boolean) => { prefersDark = v } } }
})

beforeEach(() => {
  media.setPrefersDark(false)
  useThemeStore.setState({ theme: "system", resolvedTheme: "light" })
  localStorage.clear()
  document.documentElement.classList.remove("dark")
})

describe("theme-store", () => {
  it("initializes with system theme", () => {
    const s = useThemeStore.getState()
    expect(s.theme).toBe("system")
    expect(s.resolvedTheme).toBe("light")
  })

  it("setTheme updates theme and resolvedTheme for light", () => {
    useThemeStore.getState().setTheme("light")
    const s = useThemeStore.getState()
    expect(s.theme).toBe("light")
    expect(s.resolvedTheme).toBe("light")
  })

  it("setTheme updates theme and resolvedTheme for dark", () => {
    useThemeStore.getState().setTheme("dark")
    const s = useThemeStore.getState()
    expect(s.theme).toBe("dark")
    expect(s.resolvedTheme).toBe("dark")
  })

  it("setTheme updates resolvedTheme to system preference for system", () => {
    useThemeStore.getState().setTheme("system")
    const s = useThemeStore.getState()
    expect(s.theme).toBe("system")
    expect(s.resolvedTheme).toBe("light")
  })

  it("toggles the dark class on the document element", () => {
    useThemeStore.getState().setTheme("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    useThemeStore.getState().setTheme("light")
    expect(document.documentElement.classList.contains("dark")).toBe(false)
  })

  it("recomputes the resolved theme when the system preference changes", () => {
    useThemeStore.getState().setTheme("system")
    expect(media.listeners.length).toBeGreaterThan(0)
    media.setPrefersDark(true)
    media.listeners.forEach((cb) => cb({ matches: true }))
    expect(useThemeStore.getState().resolvedTheme).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })

  it("ignores system preference changes when a concrete theme is set", () => {
    useThemeStore.getState().setTheme("dark")
    media.listeners.forEach((cb) => cb({ matches: false }))
    expect(useThemeStore.getState().theme).toBe("dark")
    expect(useThemeStore.getState().resolvedTheme).toBe("dark")
  })

  it("falls back to the current theme when the persisted value is invalid", async () => {
    localStorage.setItem("theme", JSON.stringify({ state: { theme: "neon" } }))
    await useThemeStore.persist.rehydrate()
    expect(useThemeStore.getState().theme).toBe("system")
    expect(useThemeStore.getState().resolvedTheme).toBe("light")
  })

  it("accepts valid persisted themes and resolves them", async () => {
    localStorage.setItem("theme", JSON.stringify({ state: { theme: "dark" } }))
    await useThemeStore.persist.rehydrate()
    expect(useThemeStore.getState().theme).toBe("dark")
    expect(useThemeStore.getState().resolvedTheme).toBe("dark")
  })

  it("falls back when the persisted payload is not an object", async () => {
    localStorage.setItem("theme", JSON.stringify("dark"))
    await useThemeStore.persist.rehydrate()
    expect(useThemeStore.getState().theme).toBe("system")
  })

  it("persists only the theme field", () => {
    useThemeStore.getState().setTheme("dark")
    const raw = localStorage.getItem("theme")
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!)
    expect(parsed.state).toEqual({ theme: "dark" })
  })
})
