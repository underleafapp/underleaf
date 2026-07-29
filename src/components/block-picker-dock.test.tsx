import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import { BlockPickerDock } from "./block-picker-dock"
import { useEditorUIStore } from "@/lib/editor-ui-store"

describe("BlockPickerDock", () => {
  const defaultProps = {
    onAdd: vi.fn(),
    visible: true,
    canAddBlocks: () => true,
    canAddImages: () => true,
  }

  beforeEach(() => {
    useEditorUIStore.getState().setPinnedBlockTypes([])
  })

  it("shows empty state with no pinned blocks", () => {
    render(<BlockPickerDock {...defaultProps} />)
    expect(screen.getByText(/Use Add Block/)).toBeDefined()
  })

  it("applies hidden class when not visible", () => {
    const { container } = render(<BlockPickerDock {...defaultProps} visible={false} />)
    const outer = container.firstChild as HTMLElement
    expect(outer.className).toContain("hidden")
  })
})
