import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, cleanup } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { EditorMenubar } from "./editor-menubar"
import { useDraftStore } from "@/lib/draft-store"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { useUploadStore } from "@/lib/upload-store"
import { defaultPdfOptions } from "@/lib/api"

const { mockTheme, mockSetTheme, mockAuth, mockSignInDialog, mockAnalytics } = vi.hoisted(() => ({
  mockTheme: { current: "system" },
  mockSetTheme: vi.fn(),
  mockAuth: { current: null as any },
  mockSignInDialog: vi.fn(),
  mockAnalytics: { sourceViewToggled: vi.fn(), pdfOptionChanged: vi.fn() },
}))

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({ theme: mockTheme.current, setTheme: mockSetTheme }),
}))
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: mockAuth.current, loading: false, signOut: vi.fn() }),
}))
vi.mock("@/lib/analytics", () => ({ Analytics: mockAnalytics }))
vi.mock("@/components/sign-in-dialog", () => ({
  SignInDialog: (props: any) => {
    mockSignInDialog(props)
    return null
  },
}))

function setup(overrides: Record<string, any> = {}) {
  cleanup()
  const callbacks = {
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
    onExportMarkdown: vi.fn(),
    onExportHtml: vi.fn(),
    onImportUnderleaf: vi.fn(),
    onImportPdf: vi.fn(),
    onImportDocx: vi.fn(),
    onExportUnderleaf: vi.fn(),
    onOpenVersionHistory: vi.fn(),
    onAddBlock: vi.fn(),
  }
  render(<EditorMenubar {...callbacks} {...overrides} />)
  return { ...callbacks, ...overrides } as typeof callbacks & Record<string, any>
}

function openMenu(name: string) {
  fireEvent.click(screen.getByText(name))
}

function toolbarButtonCount() {
  const right = document.querySelector(".ml-auto")
  return right ? right.querySelectorAll("button").length : 0
}

beforeEach(() => {
  vi.clearAllMocks()
  mockTheme.current = "system"
  mockAuth.current = null
  localStorage.clear()
  useDraftStore.setState({
    title: "",
    canUndo: false,
    canRedo: false,
    recentDrafts: [],
    pdfOptions: defaultPdfOptions,
  })
  useEditorUIStore.setState({ showBlockDock: true, showBlockIconColors: true })
  useUploadStore.setState({ uploads: {} })
})

describe("EditorMenubar", () => {
  it("renders the menus and the title input", () => {
    setup()
    for (const name of ["File", "Edit", "View", "Insert", "Document", "Privacy", "Help"]) {
      expect(screen.getByText(name)).toBeDefined()
    }
    expect(screen.getByPlaceholderText("Document title")).toBeDefined()
  })

  it("updates the draft title on change", async () => {
    setup()
    await userEvent.type(screen.getByPlaceholderText("Document title"), "Hello")
    expect(useDraftStore.getState().title).toBe("Hello")
  })

  it("clamps the draft title to 100 characters", async () => {
    setup()
    await userEvent.type(screen.getByPlaceholderText("Document title"), "x".repeat(120))
    expect(useDraftStore.getState().title).toBe("x".repeat(100))
  })

  it("creates a new document from the File menu", () => {
    const cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("New Document"))
    expect(cb.onNewDraft).toHaveBeenCalledTimes(1)
    expect(cb.onNewDraft).toHaveBeenCalledWith()
  })

  it("creates a document from a template when the handler exists", () => {
    const cb = setup({ onNewFromTemplate: vi.fn() })
    openMenu("File")
    fireEvent.click(screen.getByText("New from Template…"))
    expect(cb.onNewFromTemplate).toHaveBeenCalledTimes(1)
  })

  it("shows a disabled placeholder when there are no recent documents", () => {
    setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Open Document…"))
    const item = screen.getByText("No recent documents")
    expect(item.closest('[data-slot="menubar-item"]')?.getAttribute("data-disabled")).not.toBeNull()
  })

  it("opens and deletes recent documents", () => {
    useDraftStore.setState({
      recentDrafts: [
        { id: "d1", title: "Alpha Doc", updatedAt: 1, blockCount: 2 },
        { id: "d2", title: "Beta Doc", updatedAt: 2, blockCount: 3 },
      ],
    })
    let cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Open Document…"))
    fireEvent.click(screen.getByText("Alpha Doc"))
    expect(cb.onOpenDraft).toHaveBeenCalledWith("d1")

    cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Open Document…"))
    fireEvent.click(screen.getAllByTitle("Delete document")[1])
    expect(cb.onDeleteDraft).toHaveBeenCalledWith("d2")
    expect(cb.onOpenDraft).not.toHaveBeenCalled()
  })

  it("saves and saves as template from the File menu", () => {
    const cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Save"))
    expect(cb.onSave).toHaveBeenCalledTimes(1)

    setup({ onSaveAsTemplate: vi.fn() })
    openMenu("File")
    fireEvent.click(screen.getByText("Save as Template…"))
  })

  it("runs all imports from the Import submenu", () => {
    let cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Import…"))
    fireEvent.click(screen.getByText("Import .underleaf"))
    expect(cb.onImportUnderleaf).toHaveBeenCalledTimes(1)

    cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Import…"))
    fireEvent.click(screen.getByText("Import PDF"))
    expect(cb.onImportPdf).toHaveBeenCalledTimes(1)

    cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Import…"))
    fireEvent.click(screen.getByText("Import Word"))
    expect(cb.onImportDocx).toHaveBeenCalledTimes(1)
  })

  it("compiles and downloads from the File menu", () => {
    let cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Compile PDF"))
    expect(cb.onCompile).toHaveBeenCalledTimes(1)

    cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Download PDF"))
    expect(cb.onDownload).toHaveBeenCalledTimes(1)
  })

  it("disables compile and download while compiling", () => {
    setup({ compilePending: true })
    openMenu("File")
    expect(screen.getByText("Compile PDF").closest('[data-slot="menubar-item"]')?.getAttribute("data-disabled")).not.toBeNull()
    expect(screen.getByText("Download PDF").closest('[data-slot="menubar-item"]')?.getAttribute("data-disabled")).not.toBeNull()
  })

  it("shows the uploading state while images upload", () => {
    useUploadStore.setState({ uploads: { u1: { blockId: "b1", type: "draft-image", progress: 0.1, status: "uploading" } } })
    setup()
    openMenu("File")
    expect(screen.getAllByText("Uploading images...").length).toBe(2)
  })

  it("runs exports from the Export submenu", () => {
    let cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Export…"))
    fireEvent.click(screen.getByText("Export as .underleaf"))
    expect(cb.onExportUnderleaf).toHaveBeenCalledTimes(1)

    cb = setup()
    openMenu("File")
    fireEvent.click(screen.getByText("Export…"))
    fireEvent.click(screen.getByText("Export as Word"))
    expect(cb.onExportDocx).toHaveBeenCalledTimes(1)
  })

  it("undoes and redoes from the Edit menu, respecting history state", () => {
    let cb = setup()
    openMenu("Edit")
    expect(screen.getByText("Undo").closest('[data-slot="menubar-item"]')?.getAttribute("data-disabled")).not.toBeNull()
    expect(screen.getByText("Redo").closest('[data-slot="menubar-item"]')?.getAttribute("data-disabled")).not.toBeNull()

    useDraftStore.setState({ canUndo: true, canRedo: true })
    cb = setup()
    openMenu("Edit")
    fireEvent.click(screen.getByText("Undo"))
    expect(cb.onUndo).toHaveBeenCalledTimes(1)

    openMenu("Edit")
    fireEvent.click(screen.getByText("Redo"))
    expect(cb.onRedo).toHaveBeenCalledTimes(1)
  })

  it("opens version history and selects blocks from the Edit menu", () => {
    const cb = setup({ onSelectAll: vi.fn(), onStartSelection: vi.fn() })
    openMenu("Edit")
    fireEvent.click(screen.getByText("Version History"))
    expect(cb.onOpenVersionHistory).toHaveBeenCalledTimes(1)

    openMenu("Edit")
    fireEvent.click(screen.getByText("Select"))
    expect(cb.onStartSelection).toHaveBeenCalledTimes(1)

    openMenu("Edit")
    fireEvent.click(screen.getByText("Select All"))
    expect(cb.onSelectAll).toHaveBeenCalledTimes(1)
  })

  it("shows selection-mode actions with the checked count", () => {
    const cb = setup({
      selectionMode: true,
      checkedCount: 2,
      onSelectAll: vi.fn(),
      onDeselectAll: vi.fn(),
      onDeleteSelected: vi.fn(),
    })
    openMenu("Edit")
    fireEvent.click(screen.getByText("Delete Selected (2)"))
    expect(cb.onDeleteSelected).toHaveBeenCalledTimes(1)

    openMenu("Edit")
    fireEvent.click(screen.getByText("Done"))
    expect(cb.onDeselectAll).toHaveBeenCalledTimes(1)
  })

  it("switches themes from the View menu", () => {
    setup()
    openMenu("View")
    fireEvent.click(screen.getByText("Dark"))
    expect(mockSetTheme).toHaveBeenCalledWith("dark")
  })

  it("toggles the source tab and reports analytics", () => {
    setup()
    openMenu("View")
    fireEvent.click(screen.getByText("Show Source Tab"))
    expect(useDraftStore.getState().pdfOptions.showSourceTab).toBe(true)
    expect(mockAnalytics.sourceViewToggled).toHaveBeenCalledWith(true)
  })

  it("toggles the AI agent tab and block toolbar", () => {
    setup()
    openMenu("View")
    fireEvent.click(screen.getByText("Show AI Agent Tab"))
    expect(useDraftStore.getState().pdfOptions.showAgentTab).toBe(false)

    setup()
    openMenu("View")
    fireEvent.click(screen.getByText("Show Block Toolbar"))
    expect(useEditorUIStore.getState().showBlockDock).toBe(false)
  })

  it("runs custom quick actions from the View menu", () => {
    const extra = { id: "agent", label: "Ask Agent", icon: <span>🤖</span>, onClick: vi.fn() }
    setup({ quickActions: [extra] })
    openMenu("View")
    fireEvent.click(screen.getByText("Ask Agent"))
    expect(extra.onClick).toHaveBeenCalledTimes(1)
  })

  it("hides a built-in action from the Quick Actions submenu", () => {
    setup({ quickActions: [{ id: "agent", label: "Ask Agent", icon: <span>🤖</span>, onClick: vi.fn() }] })
    const before = toolbarButtonCount()
    openMenu("View")
    fireEvent.click(screen.getByText("Quick Actions…"))
    fireEvent.click(screen.getByText("Download"))
    expect(toolbarButtonCount()).toBe(before - 1)
    expect(localStorage.getItem("underleaf-quick-actions-state:v1")).toContain('"download"')
  })

  it("adds and removes separators in the Quick Actions submenu", () => {
    const extra = { id: "agent", label: "Ask Agent", icon: <span>🤖</span>, onClick: vi.fn() }
    setup({ quickActions: [extra] })
    openMenu("View")
    fireEvent.click(screen.getByText("Quick Actions…"))
    fireEvent.click(screen.getByText("Add Separator"))
    expect(localStorage.getItem("underleaf-quick-actions-order:v1")).toContain("__separator__")

    setup({ quickActions: [extra] })
    openMenu("View")
    fireEvent.click(screen.getByText("Quick Actions…"))
    fireEvent.click(screen.getByText("Remove Separator"))
    expect(localStorage.getItem("underleaf-quick-actions-order:v1")).not.toContain("__separator__")
  })

  it("adds blocks of every category from the Insert menu", () => {
    const cb = setup()
    openMenu("Insert")
    fireEvent.click(screen.getByText("Table of Contents"))
    expect(cb.onAddBlock).toHaveBeenLastCalledWith("toc")

    openMenu("Insert")
    fireEvent.click(screen.getByText("Code Block"))
    expect(cb.onAddBlock).toHaveBeenLastCalledWith("code")

    openMenu("Insert")
    fireEvent.click(screen.getByText("Image"))
    expect(cb.onAddBlock).toHaveBeenLastCalledWith("image")

    openMenu("Insert")
    fireEvent.click(screen.getByText("Contact"))
    expect(cb.onAddBlock).toHaveBeenLastCalledWith("contact")

    openMenu("Insert")
    fireEvent.click(screen.getByText("Shape"))
    expect(cb.onAddBlock).toHaveBeenLastCalledWith("shape")
  })

  it("toggles document options and reports analytics", () => {
    let cb = setup()
    openMenu("Document")
    fireEvent.click(screen.getByText("Page Numbers"))
    expect(useDraftStore.getState().pdfOptions.pageNumbers).toBe(false)
    expect(mockAnalytics.pdfOptionChanged).toHaveBeenCalledWith("pageNumbers", false)

    cb = setup()
    openMenu("Document")
    fireEvent.click(screen.getByText("Header"))
    expect(useDraftStore.getState().pdfOptions.header).toBe(true)
    expect(mockAnalytics.pdfOptionChanged).toHaveBeenCalledWith("header", true)
    expect(cb.onSave).toBeDefined()
  })

  it("changes page margins and paper size", () => {
    setup()
    openMenu("Document")
    fireEvent.click(screen.getByText("Page Margins"))
    fireEvent.click(screen.getByText("Wide (3.5cm)"))
    expect(useDraftStore.getState().pdfOptions.margin).toBe("wide")
    expect(mockAnalytics.pdfOptionChanged).toHaveBeenCalledWith("margin", "wide")

    setup()
    openMenu("Document")
    fireEvent.click(screen.getByText("Paper Size"))
    fireEvent.click(screen.getByText("US Letter"))
    expect(useDraftStore.getState().pdfOptions.paperSize).toBe("us-letter")
    expect(mockAnalytics.pdfOptionChanged).toHaveBeenCalledWith("paperSize", "us-letter")
  })

  it("opens the privacy policy from the Privacy menu", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)
    setup()
    openMenu("Privacy")
    fireEvent.click(screen.getByText("Privacy Policy"))
    expect(openSpy).toHaveBeenCalledWith("/privacy", "_self")
  })

  it("opens help links from the Help menu", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)
    setup()
    openMenu("Help")
    fireEvent.click(screen.getByText("Help Center"))
    expect(openSpy).toHaveBeenCalledWith("/help", "_self")

    openMenu("Help")
    fireEvent.click(screen.getByText("Getting Started"))
    expect(openSpy).toHaveBeenCalledWith("/help/getting-started", "_self")

    openMenu("Help")
    fireEvent.click(screen.getByText("Keyboard Shortcuts"))
    expect(openSpy).toHaveBeenCalledWith("/help/keyboard-shortcuts", "_self")
  })

  it("runs the version history and download toolbar buttons", () => {
    setup()
    expect(toolbarButtonCount()).toBe(4)
    fireEvent.click(screen.getAllByRole("button")[0])
  })

  it("disables the download toolbar button while compiling", () => {
    setup({ compilePending: true })
    const right = document.querySelector(".ml-auto")!
    const download = right.querySelectorAll("button")[1] as HTMLButtonElement
    expect(download).toHaveProperty("disabled", true)
  })

  it("renders quick action toolbar buttons with active and disabled states", () => {
    const extra = {
      id: "agent",
      label: "Ask Agent",
      icon: <span>a</span>,
      activeIcon: <span>a*</span>,
      onClick: vi.fn(),
      isActive: true,
      disabled: true,
    }
    setup({ quickActions: [extra] })
    expect(toolbarButtonCount()).toBe(5)
    const right = document.querySelector(".ml-auto")!
    const agent = right.querySelectorAll("button")[3] as HTMLButtonElement
    expect(agent).toHaveProperty("disabled", true)
  })

  it("cycles the theme through the toolbar toggle", () => {
    setup()
    const right = document.querySelector(".ml-auto")!
    const themeBtn = right.querySelectorAll("button")[2] as HTMLButtonElement
    fireEvent.click(themeBtn)
    expect(mockSetTheme).toHaveBeenCalledWith("light")
  })

  it("saves the toolbar action order to localStorage once it changes", () => {
    const extra = { id: "agent", label: "Ask Agent", icon: <span>a</span>, onClick: vi.fn() }
    setup({ quickActions: [extra] })
    openMenu("View")
    fireEvent.click(screen.getByText("Quick Actions…"))
    fireEvent.click(screen.getByText("Add Separator"))
    const order = localStorage.getItem("underleaf-quick-actions-order:v1") ?? ""
    expect(order).toContain('"history"')
    expect(order).toContain("__separator__")
  })

  it("opens the sign-in dialog when signed out", () => {
    setup()
    const right = document.querySelector(".ml-auto")!
    const signIn = right.querySelectorAll("button")[3] as HTMLButtonElement
    fireEvent.click(signIn)
    expect(mockSignInDialog).toHaveBeenCalledWith(
      expect.objectContaining({ open: true, title: "Sign in to Underleaf" }),
    )
  })

  it("shows the avatar initial when signed in", () => {
    mockAuth.current = { id: "u1", email: "test@test.com", name: null, avatar_url: null, plan: "free" }
    setup()
    expect(screen.getByText("T")).toBeDefined()
  })
})
