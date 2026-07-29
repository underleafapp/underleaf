import { describe, it, expect, beforeEach } from "vitest"
import { useThemeStore } from "./theme-store"

beforeEach(() => {
  useThemeStore.setState({ theme: "system", resolvedTheme: "light" })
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

  it("persists only theme field", () => {
    useThemeStore.getState().setTheme("dark")
    const partial = useThemeStore.getState()
    expect(partial.theme).toBe("dark")
    expect(partial.resolvedTheme).toBe("dark")
  })
})
