import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { SidebarDocItem } from "./sidebar-doc-item"
import type { DraftMeta } from "@/editor/document/repository"

const baseDoc: DraftMeta = {
  id: "doc-1",
  title: "Test Document",
  updatedAt: Date.now(),
}

describe("SidebarDocItem", () => {
  it("uses regular icon weight when unselected and fill weight when selected", () => {
    const onSelect = vi.fn()
    const onTogglePin = vi.fn()
    const onRename = vi.fn()
    const onDuplicate = vi.fn()
    const onDelete = vi.fn()

    const { rerender } = render(
      <SidebarDocItem
        doc={baseDoc}
        isSelected={false}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onRename={onRename}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
    )

    // Unselected icon should have weight="regular" (or not fill)
    const iconUnselected = screen.getByRole("button", { name: "Test Document" }).querySelector("svg")
    expect(iconUnselected).toBeTruthy()
    const unselectedHtml = iconUnselected?.innerHTML

    rerender(
      <SidebarDocItem
        doc={baseDoc}
        isSelected={true}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onRename={onRename}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
    )

    const iconSelected = screen.getByRole("button", { name: "Test Document" }).querySelector("svg")
    expect(iconSelected).toBeTruthy()
    // SVG contents differ between regular and fill
    expect(iconSelected?.innerHTML).not.toEqual(unselectedHtml)
  })

  it("draws document icons in ink, never a per-document color", () => {
    render(
      <SidebarDocItem
        doc={baseDoc}
        onSelect={vi.fn()}
        onTogglePin={vi.fn()}
        onRename={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
      />
    )
    const icon = screen.getByRole("button", { name: "Test Document" }).querySelector("svg")
    expect(icon?.getAttribute("class")).toContain("text-ink-faint")
    expect(icon?.getAttribute("class")).not.toMatch(/text-(blue|purple|amber|emerald|rose|indigo)-/)
  })

  it("does not render a standalone pin button on the row", () => {
    const onSelect = vi.fn()
    const onTogglePin = vi.fn()
    const onRename = vi.fn()
    const onDuplicate = vi.fn()
    const onDelete = vi.fn()

    render(
      <SidebarDocItem
        doc={baseDoc}
        isPinned={false}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onRename={onRename}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
    )

    expect(screen.queryByRole("button", { name: /Pin Test Document/i })).toBeNull()
    expect(screen.queryByRole("button", { name: /Unpin Test Document/i })).toBeNull()
  })

  it("has pin and unpin actions exclusively inside the ellipsis dropdown menu", () => {
    const onSelect = vi.fn()
    const onTogglePin = vi.fn()
    const onRename = vi.fn()
    const onDuplicate = vi.fn()
    const onDelete = vi.fn()

    const { rerender } = render(
      <SidebarDocItem
        doc={baseDoc}
        isPinned={false}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onRename={onRename}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
    )

    // Open dropdown
    const optionsBtn = screen.getByRole("button", { name: /Options for Test Document/i })
    fireEvent.click(optionsBtn)

    const pinMenuItem = screen.getByRole("menuitem", { name: /^Pin$/i })
    expect(pinMenuItem).toBeDefined()
    fireEvent.click(pinMenuItem)
    expect(onTogglePin).toHaveBeenCalledTimes(1)

    // Rerender as pinned
    rerender(
      <SidebarDocItem
        doc={baseDoc}
        isPinned={true}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onRename={onRename}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
    )

    fireEvent.click(optionsBtn)
    const unpinMenuItem = screen.getByRole("menuitem", { name: /^Unpin$/i })
    expect(unpinMenuItem).toBeDefined()
    fireEvent.click(unpinMenuItem)
    expect(onTogglePin).toHaveBeenCalledTimes(2)
  })
})
