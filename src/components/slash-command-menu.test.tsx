import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { SlashCommandMenu } from "./slash-command-menu"

const position = { left: 40, top: 40, bottom: 60 }

describe("SlashCommandMenu", () => {
  it("renders filtered commands with listbox semantics", () => {
    render(
      <SlashCommandMenu
        query="diagram"
        position={position}
        activeType="mermaid"
        canInsert={() => true}
        onActiveTypeChange={vi.fn()}
        onSelect={vi.fn()}
      />,
    )

    expect(screen.getByRole("listbox", { name: "Insert block" })).toBeInTheDocument()
    expect(screen.getByRole("option", { name: /Mermaid Diagram/ })).toHaveAttribute("aria-selected", "true")
    expect(screen.queryByRole("option", { name: /Cover Page/ })).not.toBeInTheDocument()
  })

  it("selects enabled commands and never invokes disabled commands", () => {
    const onSelect = vi.fn()
    render(
      <SlashCommandMenu
        query=""
        position={position}
        activeType="section"
        canInsert={(type) => type !== "image"}
        onActiveTypeChange={vi.fn()}
        onSelect={onSelect}
      />,
    )

    fireEvent.click(screen.getByRole("option", { name: /Section/ }))
    fireEvent.click(screen.getByRole("option", { name: /Image/ }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith("section")
    expect(screen.getByRole("option", { name: /Image/ })).toBeDisabled()
  })

  it("moves the active command on pointer hover", () => {
    const onActiveTypeChange = vi.fn()
    render(
      <SlashCommandMenu
        query=""
        position={position}
        activeType="cover"
        canInsert={() => true}
        onActiveTypeChange={onActiveTypeChange}
        onSelect={vi.fn()}
      />,
    )

    fireEvent.mouseEnter(screen.getByRole("option", { name: /Section/ }))
    expect(onActiveTypeChange).toHaveBeenCalledWith("section")
  })

  it("keeps the keyboard-active option visible", () => {
    const scrollIntoView = vi.fn()
    const original = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = scrollIntoView
    const { rerender } = render(
      <SlashCommandMenu
        query=""
        position={position}
        activeType="cover"
        canInsert={() => true}
        onActiveTypeChange={vi.fn()}
        onSelect={vi.fn()}
      />,
    )

    rerender(
      <SlashCommandMenu
        query=""
        position={position}
        activeType="bibliography"
        canInsert={() => true}
        onActiveTypeChange={vi.fn()}
        onSelect={vi.fn()}
      />,
    )

    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: "nearest" })
    HTMLElement.prototype.scrollIntoView = original
  })
})
