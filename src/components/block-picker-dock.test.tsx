import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { BlockPickerDock } from "./block-picker-dock"
import type { BlockType } from "@/types/block"

describe("BlockPickerDock", () => {
  const defaultProps = {
    onAdd: vi.fn(),
    visible: true,
    pinnedTypes: [] as BlockType[],
    canAddBlocks: () => true,
    canAddImages: () => true,
  }

  it("renders visible state", () => {
    render(<BlockPickerDock {...defaultProps} />)
    expect(screen.getByText(/use add block/i)).toBeDefined()
  })

  it("applies hidden class when not visible", () => {
    const { container } = render(<BlockPickerDock {...defaultProps} visible={false} />)
    const outer = container.firstChild as HTMLElement
    expect(outer.className).toContain("hidden")
  })

  it("renders pinned block type buttons", async () => {
    const onAdd = vi.fn()
    render(<BlockPickerDock {...defaultProps} pinnedTypes={["section"]} onAdd={onAdd} />)
    expect(screen.getByRole("button")).toBeDefined()
  })
})
