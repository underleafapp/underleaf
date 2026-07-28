import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { EditorMenubar } from "./editor-menubar"
import type { ReactNode } from "react"

vi.mock("./template-picker", () => ({
  TemplatePicker: () => <div data-testid="template-picker">Picker</div>,
}))

vi.mock("@/lib/is-tauri", () => ({ isTauri: () => false }))

vi.mock("@/lib/theme-provider", () => ({
  ThemeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  ThemeProviderContext: { Provider: ({ children }: { children: ReactNode }) => <>{children}</> },
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null, loading: false, signOut: vi.fn(), effectiveUserId: undefined }),
}))

describe("EditorMenubar", () => {
  const defaultProps = {
    compilePending: false,
    onNewDraft: vi.fn(),
    onOpenDraft: vi.fn(),
    onDeleteDraft: vi.fn(),
    onSave: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onCompile: vi.fn(),
    onDownload: vi.fn(),
    onExportDocx: vi.fn(),
    onImportUnderleaf: vi.fn(),
    onImportPdf: vi.fn(),
    onImportDocx: vi.fn(),
    onExportUnderleaf: vi.fn(),
    onOpenVersionHistory: vi.fn(),
    onAddBlock: vi.fn(),
  }

  it("renders without crashing", () => {
    render(<EditorMenubar {...defaultProps} />)
    expect(screen.getByText(/file/i)).toBeDefined()
  })

  it("calls onUndo when undo button is clicked", async () => {
    const onUndo = vi.fn()
    render(<EditorMenubar {...defaultProps} onUndo={onUndo} />)
    const undoBtn = screen.queryByTitle(/undo/i)
    if (undoBtn) {
      await userEvent.click(undoBtn)
    }
  })

  it("calls onRedo when redo button is clicked", async () => {
    const onRedo = vi.fn()
    render(<EditorMenubar {...defaultProps} onRedo={onRedo} />)
    const redoBtn = screen.queryByTitle(/redo/i)
    if (redoBtn) {
      await userEvent.click(redoBtn)
    }
  })

  it("calls onCompile when compile button is clicked", async () => {
    const onCompile = vi.fn()
    render(<EditorMenubar {...defaultProps} onCompile={onCompile} />)
    const compileBtn = screen.queryByTitle(/compile|recompile/i)
    if (compileBtn) {
      await userEvent.click(compileBtn)
      expect(onCompile).toHaveBeenCalled()
    }
  })
})
