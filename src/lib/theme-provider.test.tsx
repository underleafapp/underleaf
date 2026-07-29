import { describe, it, expect, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ThemeProvider, useTheme } from "./theme-provider"
import { useThemeStore } from "./theme-store"

function TestComponent() {
  const { theme, setTheme, resolvedTheme } = useTheme()
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <span data-testid="resolved">{resolvedTheme}</span>
      <button type="button" onClick={() => setTheme("dark")}>Set Dark</button>
      <button type="button" onClick={() => setTheme("light")}>Set Light</button>
    </div>
  )
}

function renderWithTheme() {
  return render(
    <ThemeProvider>
      <TestComponent />
    </ThemeProvider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  useThemeStore.setState({ theme: "system", resolvedTheme: "light" })
})

describe("ThemeProvider", () => {
  it("provides default theme as system", () => {
    renderWithTheme()
    expect(screen.getByTestId("theme").textContent).toBe("system")
  })

  it("resolves light theme by default", () => {
    renderWithTheme()
    expect(screen.getByTestId("resolved").textContent).toBe("light")
  })

  it("sets theme to dark on button click", async () => {
    const user = userEvent.setup()
    renderWithTheme()
    await user.click(screen.getByText("Set Dark"))
    expect(screen.getByTestId("theme").textContent).toBe("dark")
    expect(screen.getByTestId("resolved").textContent).toBe("dark")
  })

  it("sets theme to light on button click", async () => {
    const user = userEvent.setup()
    renderWithTheme()
    await user.click(screen.getByText("Set Light"))
    expect(screen.getByTestId("theme").textContent).toBe("light")
  })

  it("toggles dark class on html element", async () => {
    const user = userEvent.setup()
    renderWithTheme()
    expect(document.documentElement.classList.contains("dark")).toBe(false)
    await user.click(screen.getByText("Set Dark"))
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })
})

describe("useTheme", () => {
  it("returns default state when used outside ThemeProvider", () => {
    render(<TestComponent />)
    expect(screen.getByTestId("theme").textContent).toBe("system")
  })
})
