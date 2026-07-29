import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MacosToolbar } from "./macos-toolbar"
import { ThemeProvider } from "@/lib/theme-provider"
import { useDraftStore } from "@/lib/draft-store"

function renderToolbar(props: Partial<React.ComponentProps<typeof MacosToolbar>> = {}) {
  return render(
    <ThemeProvider>
      <MacosToolbar
        compilePending={false}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onCompile={vi.fn()}
        onDownload={vi.fn()}
        onOpenVersionHistory={vi.fn()}
        {...props}
      />
    </ThemeProvider>,
  )
}

describe("MacosToolbar", () => {
  beforeEach(() => {
    useDraftStore.getState().resetDraftStore()
  })

  it("renders undo and redo buttons", () => {
    renderToolbar()
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Redo" })).toBeInTheDocument()
  })

  it("disables undo/redo when not available", () => {
    useDraftStore.getState().resetDraftStore()
    renderToolbar()
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled()
  })

  it("enables undo/redo when available", () => {
    useDraftStore.setState({ canUndo: true, canRedo: true })
    renderToolbar()
    expect(screen.getByRole("button", { name: "Undo" })).not.toBeDisabled()
    expect(screen.getByRole("button", { name: "Redo" })).not.toBeDisabled()
  })

  it("calls onUndo when undo button clicked", async () => {
    const onUndo = vi.fn()
    const user = userEvent.setup()
    useDraftStore.setState({ canUndo: true })
    renderToolbar({ onUndo })
    await user.click(screen.getByRole("button", { name: "Undo" }))
    expect(onUndo).toHaveBeenCalledTimes(1)
  })

  it("calls onRedo when redo button clicked", async () => {
    const onRedo = vi.fn()
    const user = userEvent.setup()
    useDraftStore.setState({ canRedo: true })
    renderToolbar({ onRedo })
    await user.click(screen.getByRole("button", { name: "Redo" }))
    expect(onRedo).toHaveBeenCalledTimes(1)
  })

  it("calls onCompile when compile button clicked", async () => {
    const onCompile = vi.fn()
    const user = userEvent.setup()
    renderToolbar({ onCompile })
    await user.click(screen.getByRole("button", { name: "Compile PDF" }))
    expect(onCompile).toHaveBeenCalledTimes(1)
  })

  it("calls onDownload when download button clicked", async () => {
    const onDownload = vi.fn()
    const user = userEvent.setup()
    renderToolbar({ onDownload })
    await user.click(screen.getByRole("button", { name: "Download PDF" }))
    expect(onDownload).toHaveBeenCalledTimes(1)
  })

  it("calls onOpenVersionHistory when history button clicked", async () => {
    const onOpenVersionHistory = vi.fn()
    const user = userEvent.setup()
    renderToolbar({ onOpenVersionHistory })
    await user.click(screen.getByRole("button", { name: "Version History" }))
    expect(onOpenVersionHistory).toHaveBeenCalledTimes(1)
  })

  it("renders quick actions", () => {
    renderToolbar({
      quickActions: [{ id: "test", icon: <span>🔍</span>, label: "Search", onClick: vi.fn() }],
    })
    expect(screen.getByText("🔍")).toBeInTheDocument()
  })

  it("shows spinner when compilePending is true", () => {
    renderToolbar({ compilePending: true })
    const buttons = screen.getAllByRole("button", { name: "Compiling" })
    const compileBtn = buttons[0]
    expect(compileBtn).toBeDisabled()
    expect(compileBtn.querySelector("svg.animate-spin")).toBeTruthy()
  })
})
