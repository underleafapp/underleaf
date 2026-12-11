import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { ModeToggle } from "./mode-toggle"
import { ThemeProvider } from "@/lib/theme-provider"

function renderWithTheme() {
  return render(
    <ThemeProvider>
      <ModeToggle />
    </ThemeProvider>,
  )
}

describe("ModeToggle", () => {
  it("renders the theme toggle button", () => {
    renderWithTheme()
    const button = screen.getByRole("button")
    expect(button).toBeInTheDocument()
  })

  it("button has accessible title", () => {
    renderWithTheme()
    const button = screen.getByTitle(/mode/i)
    expect(button).toBeInTheDocument()
  })
})
