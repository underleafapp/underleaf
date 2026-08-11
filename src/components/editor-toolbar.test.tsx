import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, cleanup } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { EditorToolbar } from "./editor-toolbar"
import { useDraftStore } from "@/lib/draft-store"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { useUploadStore } from "@/lib/upload-store"
import { defaultPdfOptions } from "@/lib/api"

const { mockTheme, mockSetTheme, mockCmdMenu, mockSignInDialog } = vi.hoisted(() => ({
  mockTheme: { current: "system", isDesktop: false },
  mockSetTheme: vi.fn(),
  mockCmdMenu: { setOpen: vi.fn() },
  mockSignInDialog: vi.fn(),
}))

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({ theme: mockTheme.current, setTheme: mockSetTheme }),
}))
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null }),
}))
vi.mock("@/components/command-menu", () => ({
  useCommandMenu: () => mockCmdMenu,
}))
vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => mockTheme.isDesktop === true,
  isMacOS: vi.fn(() => false),
}))
vi.mock("@/components/sign-in-dialog", () => ({
  SignInDialog: (props: any) => {
    mockSignInDialog(props)
    return null
  },
}))
vi.mock("@/components/pdf-options-submenu", () => ({
  PdfOptionsSubmenu: () => null,
}))
vi.mock("@/lib/sentry", () => ({ captureSentryException: vi.fn() }))

function setup(overrides: Partial<Parameters<typeof EditorToolbar>[0]> = {}) {
  cleanup()
  const callbacks = {
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onCompile: vi.fn(),
    onDownload: vi.fn(),
    onExportDocx: vi.fn(),
    onExportUnderleaf: vi.fn(),
    onOpenVersionHistory: vi.fn(),
    onNewDraft: vi.fn(),
    onSave: vi.fn(),
    onImportUnderleaf: vi.fn(),
    onImportPdf: vi.fn(),
    onImportDocx: vi.fn(),
    onImportImage: vi.fn(),
    onToggleSettings: vi.fn(),
  }
  render(<EditorToolbar compilePending={false} {...callbacks} {...overrides} />)
  return { ...callbacks, ...overrides }
}

async function openMoreMenu() {
  fireEvent.click(screen.getByRole("button", { name: "More actions" }))
}

beforeEach(() => {
  vi.clearAllMocks()
  mockTheme.current = "system"
  mockTheme.isDesktop = false
  useDraftStore.setState({ title: "", canUndo: false, canRedo: false, pdfOptions: defaultPdfOptions })
  useEditorUIStore.setState({ showBlockDock: true, showPdfPreview: true, showBlockIconColors: true })
  useUploadStore.setState({ uploads: {} })
})

describe("EditorToolbar", () => {
  it("renders the title and updates the draft store on change", async () => {
    setup()
    const input = screen.getByPlaceholderText("Untitled") as HTMLInputElement
    await userEvent.type(input, "My Report")
    expect(useDraftStore.getState().title).toBe("My Report")
  })

  it("clamps the title to 100 characters", async () => {
    setup()
    const input = screen.getByPlaceholderText("Untitled") as HTMLInputElement
    await userEvent.type(input, "x".repeat(150))
    expect(useDraftStore.getState().title).toBe("x".repeat(100))
    expect(input.value).toHaveLength(100)
  })

  it("disables undo and redo when the history is empty and enables them otherwise", async () => {
    setup()
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", true)
    expect(screen.getByRole("button", { name: "Redo" })).toHaveProperty("disabled", true)

    useDraftStore.setState({ canUndo: true, canRedo: true })
    const callbacks = setup()
    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    fireEvent.click(screen.getByRole("button", { name: "Redo" }))
    expect(callbacks.onUndo).toHaveBeenCalledTimes(1)
    expect(callbacks.onRedo).toHaveBeenCalledTimes(1)
  })

  it("compiles and shows pending state while compiling", async () => {
    const callbacks = setup()
    fireEvent.click(screen.getByRole("button", { name: "Compile PDF" }))
    expect(callbacks.onCompile).toHaveBeenCalledTimes(1)

    setup({ compilePending: true })
    expect(screen.getByRole("button", { name: "Compiling" })).toHaveProperty("disabled", true)
    expect(screen.getByText("Compiling…")).toBeDefined()
  })

  it("shows the uploading state when images are being uploaded", () => {
    setup()
    useUploadStore.setState({
      uploads: { u1: { blockId: "b1", type: "draft-image", progress: 0.5, status: "uploading" } },
    })
    setup()
    const compile = screen.getByRole("button", { name: "Uploading images" })
    expect(compile).toHaveProperty("disabled", true)
    expect(screen.getByText("Uploading…")).toBeDefined()
  })

  it("runs download and export actions from the compile dropdown", () => {
    const callbacks = setup()
    fireEvent.click(screen.getByRole("button", { name: "More compile options" }))
    fireEvent.click(screen.getByText("Download PDF"))
    expect(callbacks.onDownload).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: "More compile options" }))
    fireEvent.click(screen.getByText("Export as Word"))
    expect(callbacks.onExportDocx).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: "More compile options" }))
    fireEvent.click(screen.getByText("Export as .underleaf"))
    expect(callbacks.onExportUnderleaf).toHaveBeenCalledTimes(1)
  })

  it("opens the command palette", () => {
    setup()
    fireEvent.click(screen.getByRole("button", { name: "Commands" }))
    expect(mockCmdMenu.setOpen).toHaveBeenCalledWith(true)
  })

  it("opens version history", () => {
    const callbacks = setup()
    fireEvent.click(screen.getByRole("button", { name: "Version History" }))
    expect(callbacks.onOpenVersionHistory).toHaveBeenCalledTimes(1)
  })

  it("navigates home", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)
    setup()
    fireEvent.click(screen.getByRole("button", { name: "Home" }))
    expect(openSpy).toHaveBeenCalledWith("/home", "_self")
  })

  it("creates a new document from the overflow menu", () => {
    const callbacks = setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("New Document"))
    expect(callbacks.onNewDraft).toHaveBeenCalledTimes(1)
    expect(callbacks.onNewDraft).toHaveBeenCalledWith()
  })

  it("offers 'New from Template' only when the handler is provided", () => {
    setup()
    openMoreMenu()
    expect(screen.queryByText("New from Template")).toBeNull()

    setup({ onNewFromTemplate: vi.fn() })
    openMoreMenu()
    expect(screen.getByText("New from Template")).toBeDefined()
  })

  it("saves and saves as template from the overflow menu", () => {
    const callbacks = setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("Save"))
    expect(callbacks.onSave).toHaveBeenCalledTimes(1)

    setup({ onSaveAsTemplate: vi.fn() })
    openMoreMenu()
    fireEvent.click(screen.getByText("Save as Template"))
  })

  it("runs undo and redo from the overflow menu", async () => {
    const callbacks = setup()
    useDraftStore.setState({ canUndo: true, canRedo: true })
    openMoreMenu()
    fireEvent.click(screen.getByText("Undo"))
    expect(callbacks.onUndo).toHaveBeenCalledTimes(1)

    openMoreMenu()
    fireEvent.click(screen.getByText("Redo"))
    expect(callbacks.onRedo).toHaveBeenCalledTimes(1)

    useDraftStore.setState({ canUndo: false, canRedo: false })
    setup()
    openMoreMenu()
    const undo = screen.getByText("Undo").closest('[data-slot="dropdown-menu-item"]') as HTMLElement
    const redo = screen.getByText("Redo").closest('[data-slot="dropdown-menu-item"]') as HTMLElement
    expect(undo.hasAttribute("data-disabled")).toBe(true)
    expect(redo.hasAttribute("data-disabled")).toBe(true)
  })

  it("runs every import action from the Import submenu", async () => {
    const callbacks = setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("Import"))
    fireEvent.click(screen.getByText("Import .underleaf"))
    expect(callbacks.onImportUnderleaf).toHaveBeenCalledTimes(1)

    openMoreMenu()
    fireEvent.click(screen.getByText("Import"))
    fireEvent.click(screen.getByText("Import PDF"))
    expect(callbacks.onImportPdf).toHaveBeenCalledTimes(1)

    openMoreMenu()
    fireEvent.click(screen.getByText("Import"))
    fireEvent.click(screen.getByText("Import Word"))
    expect(callbacks.onImportDocx).toHaveBeenCalledTimes(1)

    openMoreMenu()
    fireEvent.click(screen.getByText("Import"))
    fireEvent.click(screen.getByText("Import Image"))
    expect(callbacks.onImportImage).toHaveBeenCalledTimes(1)
  })

  it("opens document settings", () => {
    const callbacks = setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("Document Settings"))
    expect(callbacks.onToggleSettings).toHaveBeenCalledTimes(1)
  })

  it("toggles the AI agent tab, block dock and block icon colors", () => {
    setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("View"))
    fireEvent.click(screen.getByText("Show AI Agent Tab"))
    expect(useDraftStore.getState().pdfOptions.showAgentTab).toBe(false)

    setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("View"))
    fireEvent.click(screen.getByText("Show Block Toolbar"))
    expect(useEditorUIStore.getState().showBlockDock).toBe(false)

    setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("View"))
    fireEvent.click(screen.getByText("Block Icon Colors"))
    expect(useEditorUIStore.getState().showBlockIconColors).toBe(false)
  })

  it("switches the theme from the View submenu", () => {
    setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("View"))
    fireEvent.click(screen.getByText("Dark"))
    expect(mockSetTheme).toHaveBeenCalledWith("dark")
  })

  it("enters and leaves selection mode", () => {
    const callbacks = setup({
      selectionMode: true,
      checkedCount: 3,
      onDeselectAll: vi.fn(),
      onDuplicateSelected: vi.fn(),
      onDeleteSelected: vi.fn(),
    })
    openMoreMenu()
    expect(screen.getByText("Done")).toBeDefined()
    expect(screen.getByText("Deselect All")).toBeDefined()
    expect(screen.getByText("Duplicate Selected (3)")).toBeDefined()
    expect(screen.getByText("Delete Selected (3)")).toBeDefined()

    fireEvent.click(screen.getByText("Done"))
    expect(callbacks.onDeselectAll).toHaveBeenCalledTimes(1)
  })

  it("shows 'Select Blocks' when not in selection mode", () => {
    setup({ checkedCount: 1 })
    openMoreMenu()
    fireEvent.click(screen.getByText("Select Blocks"))
  })

  it("deletes and duplicates the selected blocks", () => {
    const callbacks = setup({
      selectionMode: true,
      checkedCount: 2,
      onDeselectAll: vi.fn(),
      onDuplicateSelected: vi.fn(),
      onDeleteSelected: vi.fn(),
    })
    openMoreMenu()
    fireEvent.click(screen.getByText("Delete Selected (2)"))
    expect(callbacks.onDeleteSelected).toHaveBeenCalledTimes(1)

    openMoreMenu()
    fireEvent.click(screen.getByText("Duplicate Selected (2)"))
    expect(callbacks.onDuplicateSelected).toHaveBeenCalledTimes(1)
  })

  it("opens the sign-in dialog when signed out", () => {
    setup()
    const signIn = screen.getAllByRole("button").find((b) => !b.getAttribute("aria-label"))
    expect(signIn).toBeDefined()
    fireEvent.click(signIn!)
    expect(mockSignInDialog).toHaveBeenCalledWith(
      expect.objectContaining({ open: true, title: "Sign in to Underleaf" }),
    )
  })

  it("opens the terminal for desktop builds", () => {
    mockTheme.isDesktop = true
    const callbacks = setup({ onToggleTerminal: vi.fn() })
    fireEvent.click(screen.getByRole("button", { name: "Toggle Terminal" }))
    expect(callbacks.onToggleTerminal).toHaveBeenCalledTimes(1)

    setup({ terminalActive: true, onToggleTerminal: vi.fn() })
    expect(screen.getByRole("button", { name: "Toggle Terminal" })).toBeDefined()
  })

  it("hides the terminal for web builds", () => {
    setup()
    expect(screen.queryByRole("button", { name: "Toggle Terminal" })).toBeNull()
  })

  it("toggles the PDF preview panel", () => {
    const callbacks = setup({ onTogglePdfPreview: vi.fn() })
    fireEvent.click(screen.getByRole("button", { name: "Toggle PDF Preview" }))
    expect(callbacks.onTogglePdfPreview).toHaveBeenCalledTimes(1)
  })

  it("toggles the PDF preview from the View submenu", () => {
    const callbacks = setup({ onTogglePdfPreview: vi.fn(), pdfPreviewActive: true })
    openMoreMenu()
    fireEvent.click(screen.getByText("View"))
    fireEvent.click(screen.getByText("Show PDF Preview"))
    expect(callbacks.onTogglePdfPreview).toHaveBeenCalledTimes(1)
  })

  it("disables the Show PDF Preview item when the panel toggle is unavailable", () => {
    setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("View"))
    const item = screen.getByText("Show PDF Preview").closest('[data-slot="dropdown-menu-checkbox-item"]')
    expect(item).toHaveAttribute("data-disabled")
  })

  it("shows the active state and unviewed compile dot for the PDF preview toggle", () => {
    setup({ pdfPreviewActive: true, hasUnviewedCompile: true, onTogglePdfPreview: vi.fn() })
    expect(screen.getByRole("button", { name: "Toggle PDF Preview" })).toBeDefined()
  })

  it("hides the PDF preview toggle when unavailable", () => {
    setup()
    expect(screen.queryByRole("button", { name: "Toggle PDF Preview" })).toBeNull()
  })

  it("hides the Home button on desktop builds", () => {
    mockTheme.isDesktop = true
    setup()
    expect(screen.queryByRole("button", { name: "Home" })).toBeNull()
  })

  it("opens help center and keyboard shortcuts from the Help submenu", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)
    setup()
    openMoreMenu()
    fireEvent.click(screen.getByText("Help"))
    fireEvent.click(screen.getByText("Help Center"))
    expect(openSpy).toHaveBeenCalledWith("/help", "_self")

    openMoreMenu()
    fireEvent.click(screen.getByText("Help"))
    fireEvent.click(screen.getByText("Keyboard Shortcuts"))
    expect(openSpy).toHaveBeenCalledWith("/help/keyboard-shortcuts", "_self")
  })

  it("replays the tour and opens the privacy policy from the Help submenu", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)
    const callbacks = setup({ onReplayTour: vi.fn() })
    openMoreMenu()
    fireEvent.click(screen.getByText("Help"))
    fireEvent.click(screen.getByText("Replay Tour"))
    expect(callbacks.onReplayTour).toHaveBeenCalledTimes(1)

    openMoreMenu()
    fireEvent.click(screen.getByText("Help"))
    fireEvent.click(screen.getByText("Privacy Policy"))
    expect(openSpy).toHaveBeenCalledWith("/privacy", "_self")
  })

  it("opens the mobile blocks panel with an unviewed indicator", () => {
    const callbacks = setup({ onOpenMobileBlocks: vi.fn(), hasUnviewedBlocks: true })
    const btn = screen.getByRole("button", { name: "Blocks" })
    fireEvent.click(btn)
    expect(callbacks.onOpenMobileBlocks).toHaveBeenCalledTimes(1)
    expect(btn.querySelector("span[class*='animate-pulse']")).not.toBeNull()
  })

  it("opens the mobile preview with an unviewed compile indicator", () => {
    const callbacks = setup({ onOpenPreview: vi.fn(), hasUnviewedCompile: true })
    const btn = screen.getByRole("button", { name: "Preview" })
    fireEvent.click(btn)
    expect(callbacks.onOpenPreview).toHaveBeenCalledTimes(1)
    expect(btn.querySelector("span[class*='animate-pulse']")).not.toBeNull()
  })
})
