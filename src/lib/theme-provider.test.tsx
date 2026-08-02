import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, act } from "@testing-library/react"
import { ThemeProvider, useTheme } from "./theme-provider"
import { useThemeStore } from "./theme-store"
import type { ReactNode } from "react"

const { media } = vi.hoisted(() => {
  const listeners: Array<(event: { matches: boolean }) => void> = []
  let prefersDark = false
  Object.defineProperty(window, "matchMedia", {
    value: vi.fn(() => ({
      get matches() { return prefersDark },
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

function Probe() {
  const { theme, setTheme, resolvedTheme } = useTheme()
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <span data-testid="resolved">{resolvedTheme}</span>
      <button type="button" onClick={() => setTheme("dark")}>set-dark</button>
    </div>
  )
}

function renderWithProvider(children: ReactNode) {
  return render(<ThemeProvider>{children}</ThemeProvider>)
}

beforeEach(() => {
  media.setPrefersDark(false)
  media.listeners.length = 0
  useThemeStore.setState({ theme: "system", resolvedTheme: "light" })
  document.documentElement.classList.remove("dark")
})

describe("ThemeProvider", () => {
  it("renders children", () => {
    renderWithProvider(<span>child</span>)
    expect(document.body.textContent).toContain("child")
  })

  it("exposes the current theme through useTheme", () => {
    renderWithProvider(<Probe />)
    expect(screen.getByTestId("theme").textContent).toBe("system")
    expect(screen.getByTestId("resolved").textContent).toBe("light")
  })

  it("applies the dark class when the theme resolves to dark", () => {
    useThemeStore.setState({ theme: "dark", resolvedTheme: "dark" })
    renderWithProvider(<span>x</span>)
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })

  it("resolves system to dark when the OS prefers dark", () => {
    media.setPrefersDark(true)
    useThemeStore.setState({ theme: "system", resolvedTheme: "dark" })
    renderWithProvider(<span>x</span>)
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })

  it("listens to system preference changes while in system mode", () => {
    renderWithProvider(<span>x</span>)
    expect(media.listeners.length).toBe(1)
    act(() => {
      media.setPrefersDark(true)
      media.listeners.forEach((cb) => cb({ matches: true }))
    })
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })

  it("does not listen to system preference changes in a fixed theme", () => {
    useThemeStore.setState({ theme: "light", resolvedTheme: "light" })
    renderWithProvider(<span>x</span>)
    expect(media.listeners.length).toBe(0)
  })

  it("re-applies the class when the theme changes through the store", () => {
    renderWithProvider(<Probe />)
    act(() => {
      useThemeStore.getState().setTheme("dark")
    })
    expect(screen.getByTestId("theme").textContent).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })

  it("removes the dark class when switching back to light", () => {
    renderWithProvider(<Probe />)
    act(() => {
      useThemeStore.getState().setTheme("dark")
    })
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    act(() => {
      useThemeStore.getState().setTheme("light")
    })
    expect(document.documentElement.classList.contains("dark")).toBe(false)
  })
})
