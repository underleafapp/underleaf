import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { SidebarDocItem, DOC_ICON_COLORS, getDocIconColor } from "./sidebar-doc-item"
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
    const iconUnselected = screen.getByRole("button", { name: "Test Document" }).querySelector("svg.mac-sb-icon")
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

    const iconSelected = screen.getByRole("button", { name: "Test Document" }).querySelector("svg.mac-sb-icon")
    expect(iconSelected).toBeTruthy()
    // SVG contents differ between regular and fill
    expect(iconSelected?.innerHTML).not.toEqual(unselectedHtml)
  })

  it("cycles through colors based on colorIndex and never uses neutral gray", () => {
    const onSelect = vi.fn()
    const onTogglePin = vi.fn()
    const onRename = vi.fn()
    const onDuplicate = vi.fn()
    const onDelete = vi.fn()

    DOC_ICON_COLORS.forEach((expectedColor, index) => {
      const { unmount } = render(
        <SidebarDocItem
          doc={{ ...baseDoc, id: `doc-${index}` }}
          colorIndex={index}
          onSelect={onSelect}
          onTogglePin={onTogglePin}
          onRename={onRename}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
        />
      )

      const icon = screen.getByRole("button", { name: "Test Document" }).querySelector("svg.mac-sb-icon")
      expect(icon?.getAttribute("class")).toContain(expectedColor.split(" ")[0])
      expect(icon?.getAttribute("class")).not.toContain("text-muted-foreground")
      unmount()
    })
  })

  it("falls back to deterministic color hash when colorIndex is omitted", () => {
    const color1 = getDocIconColor(undefined, "abc")
    const color2 = getDocIconColor(undefined, "abc")
    expect(color1).toBe(color2)
    expect(color1).not.toContain("text-muted-foreground")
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

  it("renders chats without vertical border lines, using 13px font size and unfaded text", () => {
    const onSelectChat = vi.fn()
    const { container } = render(
      <SidebarDocItem
        doc={baseDoc}
        chats={[{ id: "c1", title: "Research Chat", createdAt: Date.now(), updatedAt: Date.now() }]}
        isExpanded={true}
        onSelectChat={onSelectChat}
        onSelect={vi.fn()}
        onTogglePin={vi.fn()}
        onRename={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
      />
    )

    // Verify chat container has no vertical border
    const chatContainer = container.querySelector(".ml-6")
    expect(chatContainer?.className).not.toContain("border-l")

    // Verify chat button has text-[13px] and is not faded with text-muted-foreground
    const chatBtn = screen.getByRole("button", { name: "Research Chat" })
    expect(chatBtn.className).toContain("text-[13px]")
    expect(chatBtn.className).not.toContain("text-muted-foreground")
  })
})
