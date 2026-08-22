import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { SlashCommandMenu, filterSlashCommands, SLASH_COMMANDS } from "./slash-command-menu"

describe("SlashCommandMenu", () => {
  it("filters slash commands by title and keyword", () => {
    const headingResults = filterSlashCommands("h1")
    expect(headingResults.some((c) => c.id === "heading-1")).toBe(true)

    const mathResults = filterSlashCommands("math")
    expect(mathResults.some((c) => c.id === "math")).toBe(true)

    const codeResults = filterSlashCommands("py")
    expect(codeResults.some((c) => c.id === "code")).toBe(true)

    const quoteResults = filterSlashCommands(">")
    expect(quoteResults.some((c) => c.id === "blockquote")).toBe(true)
  })

  it("returns all commands when query is empty or just slash", () => {
    expect(filterSlashCommands("").length).toBe(SLASH_COMMANDS.length)
    expect(filterSlashCommands("/").length).toBe(SLASH_COMMANDS.length)
  })

  it("renders command items and handles item selection", () => {
    const handleSelect = vi.fn()
    const handleClose = vi.fn()

    render(
      <SlashCommandMenu
        query="/math"
        onSelect={handleSelect}
        onClose={handleClose}
      />
    )

    const mathItem = screen.getByText("Math Equation")
    expect(mathItem).toBeInTheDocument()

    fireEvent.click(mathItem)
    expect(handleSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "math",
        type: "math",
      })
    )
  })

  it("supports keyboard navigation: Enter selects and Escape closes", () => {
    const handleSelect = vi.fn()
    const handleClose = vi.fn()

    const { container } = render(
      <SlashCommandMenu
        query="/h1"
        onSelect={handleSelect}
        onClose={handleClose}
      />
    )

    const menu = container.firstChild as HTMLElement
    fireEvent.keyDown(menu, { key: "Enter" })
    expect(handleSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "heading-1",
        type: "heading",
      })
    )

    fireEvent.keyDown(menu, { key: "Escape" })
    expect(handleClose).toHaveBeenCalled()
  })

  it("shows empty state when no commands match", () => {
    render(
      <SlashCommandMenu
        query="/nonexistentxyz"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />
    )

    expect(screen.getByText("No matching blocks found.")).toBeInTheDocument()
  })
})
