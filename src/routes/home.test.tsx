import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"

const { mockIsDesktop, mockMaterializeImportedPlateImages } = vi.hoisted(() => ({
  mockIsDesktop: vi.fn(() => false),
  mockMaterializeImportedPlateImages: vi.fn(),
}))

const mockNavigate = vi.fn()
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: any) => ({ options }),
  useNavigate: () => mockNavigate,
  Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
  lazyRouteComponent: (fn: any) => fn,
}))

vi.mock("@/lib/auth", () => ({
  useAuth: vi.fn(),
}))

vi.mock("@/editor/document/repository", () => ({
  loadDraftMetas: vi.fn(),
  apiHeaders: vi.fn(() => ({ "Content-Type": "application/json" })),
  deleteDraft: vi.fn(),
  deleteDrafts: vi.fn(),
  renameDraft: vi.fn(),
  duplicateDraft: vi.fn(),
}))

vi.mock("@/lib/draft-preview", () => ({
  loadDraftPreview: vi.fn(),
}))

vi.mock("@/lib/utils", () => ({
  genDraftId: () => "new-draft-id",
  cn: (...args: any[]) => args.filter(Boolean).join(" "),
  getUserId: () => "user1",
}))

vi.mock("@/editor/document/storage", () => ({
  saveDocumentV2: vi.fn(async () => ({ version: 1 })),
  saveLocalDocumentV2: vi.fn(async () => ({ version: 1, filePath: "/tmp/imported.underleaf" })),
  deleteLocalDocumentV2: vi.fn(),
  loadLocalDocumentMetas: vi.fn(async () => []),
  loadDocumentV2: vi.fn(),
}))

vi.mock("@/lib/desktop-env", () => ({ isDesktop: mockIsDesktop }))

vi.mock("@/lib/import-model-to-plate", () => ({
  importModelToPlateValue: vi.fn(() => [{ id: "imported", type: "p", children: [{ text: "Imported" }] }]),
  materializeImportedPlateImages: mockMaterializeImportedPlateImages,
}))

vi.mock("@/lib/template-registry", () => ({
  getTemplate: vi.fn(() => ({ name: "Blank", id: "blank", icon: "file-text", description: "", pdfDefaults: {} })),
  getBuiltInTemplates: vi.fn(),
  getStartingTemplate: vi.fn((preferred?: string | { id?: string }) =>
    typeof preferred === "string"
      ? { name: "Blank", id: preferred, icon: "file-text", description: "", pdfDefaults: {} }
      : preferred && typeof preferred === "object" && "id" in preferred
        ? preferred
        : { name: "Blank", id: "blank", icon: "file-text", description: "", pdfDefaults: {} },
  ),
}))

vi.mock("@/lib/pdf-import", () => ({
  extractPdfStructure: vi.fn(),
}))

vi.mock("@/lib/document-import", () => ({
  importDocument: vi.fn(),
  mergeCloudOcrResult: vi.fn((result: unknown) => result),
}))

vi.mock("react-pdf", () => ({
  Document: ({ children }: any) => <div data-testid="pdf-document">{children}</div>,
  Page: ({ pageNumber }: any) => <div data-testid="pdf-page" data-page={pageNumber} />,
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
}))

vi.mock("@/lib/docx-extract", () => ({
  extractDocx: vi.fn(),
}))

vi.mock("@/lib/validation", () => ({
  validatePdfFile: vi.fn(),
  validateDocxFile: vi.fn(),
  isImageFile: vi.fn(),
}))

vi.mock("@/lib/language-map", () => ({
  isCodeFile: vi.fn(),
  EXTENSION_TO_LANGUAGE: {} as Record<string, string>,
}))

vi.mock("@/lib/analytics", () => ({
  Analytics: {
    draftCreated: vi.fn(),
    draftDeleted: vi.fn(),
    fileImported: vi.fn(),
    marketplaceOpened: vi.fn(),
    marketplaceSearched: vi.fn(),
    templateUpvoted: vi.fn(),
  },
}))

vi.mock("@/lib/api-url", () => ({
  getApiUrl: (url: string) => url,
}))

vi.mock("@/lib/marketplace", () => ({
  listMarketplaceTemplates: vi.fn(),
  toggleUpvote: vi.fn(),
}))

vi.mock("date-fns", () => ({
  formatDistanceToNow: (date: Date | number | string) => {
    const d = new Date(date)
    if (Number.isNaN(d.getTime())) throw new RangeError("Invalid time value")
    return "recently"
  },
}))

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}))

vi.mock("@phosphor-icons/react", () => ({
  PlusIcon: () => <svg />,
  UploadIcon: () => <svg />,
  TrashIcon: () => <svg />,
  CaretDownIcon: () => <svg />,
  DotsThreeIcon: () => <svg />,
  PencilIcon: () => <svg />,
  CopyIcon: () => <svg />,
  FileTextIcon: () => <svg />,
  BookIcon: () => <svg />,
  CodeIcon: () => <svg />,
  NotePencilIcon: () => <svg />,
  FlaskIcon: () => <svg />,
  SortAscendingIcon: () => <svg />,
  SortDescendingIcon: () => <svg />,
  MagnifyingGlassIcon: () => <svg />,
  SquaresFourIcon: () => <svg />,
  XIcon: () => <svg />,
  ListIcon: () => <svg />,
  CheckIcon: () => <svg />,
  SquareIcon: () => <svg />,
  CheckSquareIcon: () => <svg />,
  TextHIcon: () => <svg />,
  ParagraphIcon: () => <svg />,
  ListDashesIcon: () => <svg />,
  MathOperationsIcon: () => <svg />,
  ImageSquareIcon: () => <svg />,
  FrameCornersIcon: () => <svg />,
  SparkleIcon: () => <svg />,
  GhostIcon: () => <svg />,
  ArrowClockwiseIcon: () => <svg />,
  MinusIcon: () => <svg />,
  QuotesIcon: () => <svg />,
  TableIcon: () => <svg />,
  FolderPlusIcon: () => <svg />,
  FolderIcon: () => <svg />,
  FolderOpenIcon: () => <svg />,
  ArrowsLeftRightIcon: () => <svg />,
  HouseSimpleIcon: () => <svg />,
  PaletteIcon: () => <svg />,
  PencilSimpleIcon: () => <svg />,
}))

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled, ...props }: any) => (
    <button type="button" onClick={onClick} disabled={disabled} {...props}>{children}</button>
  ),
}))

vi.mock("@/components/ui/input", () => ({
  Input: ({ value, onChange, onKeyDown, placeholder, autoFocus, ...props }: any) => (
    <input value={value} onChange={onChange} onKeyDown={onKeyDown} placeholder={placeholder} autoFocus={autoFocus} {...props} />
  ),
}))

vi.mock("@/components/ui/card", () => ({
  Card: ({ children, ...props }: any) => <div {...props}>{children}</div>,
}))

vi.mock("@/components/ui/tabs", () => {
  let currentOnValueChange: ((value: string) => void) | undefined
  return {
    Tabs: ({ children, value, onValueChange }: any) => {
      currentOnValueChange = onValueChange
      return <div data-value={value}>{children}</div>
    },
    TabsList: ({ children }: any) => <div>{children}</div>,
    TabsTrigger: ({ children, value, onClick, ...props }: any) => (
      <button
        type="button"
        data-value={value}
        onClick={(e) => {
          onClick?.(e)
          currentOnValueChange?.(value)
        }}
        {...props}
      >
        {children}
      </button>
    ),
  }
})

vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ children }: any) => <div>{children}</div>,
  SheetTrigger: ({ children }: any) => <div>{children}</div>,
  SheetContent: ({ children, showCloseButton: _showCloseButton, ...props }: any) => <div {...props}>{children}</div>,
}))

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: any) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <div>{children}</div>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  DropdownMenuItem: ({ children, onClick, ...props }: any) => (
    <button type="button" onClick={onClick} {...props}>{children}</button>
  ),
  DropdownMenuSeparator: () => <hr />,
}))

vi.mock("@/components/app-sidebar", () => ({
  AppSidebar: (_props: any) => <div data-testid="sidebar">Sidebar</div>,
}))

vi.mock("@/components/template-card", () => ({
  TemplateCard: ({ template }: any) => (
    <div data-testid="template-card">{template.name}</div>
  ),
  TemplateCardSkeleton: () => <div data-testid="template-card-skeleton" />,
}))

vi.mock("@/components/template-detail-sheet", () => ({
  TemplateDetailSheet: ({ template, open }: any) =>
    open ? <div data-testid="template-detail">{template?.name}</div> : null,
}))

import { useAuth } from "@/lib/auth"
import { loadDraftMetas, deleteDrafts, renameDraft } from "@/editor/document/repository"
import { loadDraftPreview } from "@/lib/draft-preview"
import { getBuiltInTemplates } from "@/lib/template-registry"
import { listMarketplaceTemplates } from "@/lib/marketplace"
import { importDocument } from "@/lib/document-import"
import { toast } from "sonner"
import { deleteLocalDocumentV2, saveLocalDocumentV2 } from "@/editor/document/storage"
import type { DocumentImportResult } from "@/lib/import-model"

const mockImportDocument = vi.mocked(importDocument)

const mockUseAuth = vi.mocked(useAuth)
const mockLoadDraftMetas = vi.mocked(loadDraftMetas)
const mockLoadDraftPreview = vi.mocked(loadDraftPreview)
const mockDeleteDrafts = vi.mocked(deleteDrafts)
const mockGetBuiltInTemplates = vi.mocked(getBuiltInTemplates)
const mockListMarketplaceTemplates = vi.mocked(listMarketplaceTemplates)

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
})

const Wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)

beforeEach(() => {
  vi.clearAllMocks()
  queryClient.clear()
  mockUseAuth.mockReturnValue({ user: { id: "u1", email: "test@test.com", name: "Test", plan: "free" }, isLoading: false, userPlan: "free", effectiveUserId: "u1" } as any)
  mockLoadDraftMetas.mockResolvedValue([])
  mockLoadDraftPreview.mockResolvedValue({ items: [] })
  mockGetBuiltInTemplates.mockReturnValue([])
  mockListMarketplaceTemplates.mockResolvedValue({ templates: [], nextCursor: null })
  mockIsDesktop.mockReturnValue(false)
  mockMaterializeImportedPlateImages.mockResolvedValue([])
})

describe("DocumentsPage (home route)", () => {
  it("keeps the documents route available on desktop", async () => {
    const mod = await import("./home")
    expect(mod.Route.options.beforeLoad).toBeUndefined()
  })

  async function renderHome() {
    const mod = await import("./home")
    const raw = mod.Route.options.component as any
    let Component: any
    if (typeof raw === "function") {
      try {
        const res = raw()
        if (res && typeof res.then === "function") {
          const resolved = await res
          Component = resolved?.component || resolved?.default || resolved || raw
        } else {
          Component = raw
        }
      } catch {
        Component = raw
      }
    } else {
      Component = raw
    }
    const utils = render(<Wrapper><Component /></Wrapper>)
    return utils
  }

  it("renders the documents tab by default", async () => {
    await renderHome()
    await vi.waitFor(() => {
      expect(screen.getByText(/my documents/i)).toBeInTheDocument()
    }, { timeout: 5000 })
  })

  it("shows new document button", async () => {
    await renderHome()
    await waitFor(() => {
      const newBtns = screen.getAllByText(/new document/i)
      expect(newBtns.length).toBeGreaterThanOrEqual(1)
    })
  })

  it("navigates to new draft on new document click", async () => {
    const user = userEvent.setup()
    await renderHome()
    await waitFor(async () => {
      const newBtn = screen.getAllByText(/new document/i)[0]
      if (newBtn) {
        await user.click(newBtn)
        expect(mockNavigate).toHaveBeenCalledWith({
          to: "/new",
          search: { draft: "new-draft-id", template: "blank", isNew: true },
        })
      }
    })
  })

  it("renders templates tab", async () => {
    const user = userEvent.setup()
    await renderHome()
    const templatesTab = screen.getByRole("button", { name: "Templates" })
    await user.click(templatesTab)
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Templates" })).toBeInTheDocument()
    })
  })

  it("keeps an older marketplace response from replacing a newer filter result", async () => {
    const user = userEvent.setup()
    let resolveFirst: (value: { templates: any[]; nextCursor: null }) => void = () => {}
    const first = new Promise<{ templates: any[]; nextCursor: null }>((resolve) => { resolveFirst = resolve })
    mockListMarketplaceTemplates
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce({ templates: [{ id: "current", name: "Current filter", content: [] } as any], nextCursor: null })

    await renderHome()
    fireEvent.click(screen.getByText("Templates"))
    await waitFor(() => expect(mockListMarketplaceTemplates).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole("button", { name: "Academic" }))
    await waitFor(() => expect(mockListMarketplaceTemplates).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByText("Current filter")).toBeInTheDocument())

    resolveFirst({ templates: [{ id: "stale", name: "Stale filter", content: [] } as any], nextCursor: null })
    await Promise.resolve()
    expect(screen.queryByText("Stale filter")).not.toBeInTheDocument()
  })

  it("shows empty drafts state", async () => {
    mockLoadDraftMetas.mockResolvedValue([])
    await renderHome()
    await waitFor(() => {
      expect(screen.queryByText(/start with a pre-built template/i)).toBeInTheDocument()
    })
  })

  it("shows drafts list when drafts exist", async () => {
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Test Draft", updatedAt: Date.now(), nodeCount: 3 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Test Draft")).toBeInTheDocument()
    })
  })

  it("filters documents by title without another metadata request", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Research notes", updatedAt: Date.now(), nodeCount: 2 },
      { id: "d2", title: "Launch plan", updatedAt: Date.now(), nodeCount: 4 },
    ])
    await renderHome()
    await waitFor(() => expect(screen.getByText("Research notes")).toBeInTheDocument())

    await user.type(screen.getByRole("textbox", { name: "Search documents" }), "launch")

    expect(screen.queryByText("Research notes")).not.toBeInTheDocument()
    expect(screen.getByText("Launch plan")).toBeInTheDocument()
    expect(mockLoadDraftMetas).toHaveBeenCalledTimes(1)
  })

  it("persists the document view mode", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "View mode doc", updatedAt: Date.now(), nodeCount: 1 },
    ])
    await renderHome()
    await waitFor(() => expect(screen.getByText("View mode doc")).toBeInTheDocument())

    const listButton = screen.getByRole("button", { name: "List view" })
    await user.click(listButton)

    expect(listButton).toHaveAttribute("aria-pressed", "true")
    expect(localStorage.getItem("underleaf:document-view")).toBe("list")
  })

  it("renders drafts with a corrupt updatedAt without crashing", async () => {
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Corrupt Date Doc", updatedAt: "garbage-date-string", nodeCount: 1 } as any,
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Corrupt Date Doc")).toBeInTheDocument()
    })
  })

  it("shows template cards", async () => {
    mockGetBuiltInTemplates.mockReturnValue([
      { id: "t1", name: "Blank", description: "Start fresh", icon: "file-text" } as any,
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Blank")).toBeInTheDocument()
    })
  })

  it("shows import button for authenticated users", async () => {
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Import")).toBeInTheDocument()
    })
  })

  it("shows drafts on mount", async () => {
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Delete Me", updatedAt: Date.now(), nodeCount: 1 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Delete Me")).toBeInTheDocument()
    })
  })

  it("loads drafts on mount", async () => {
    await renderHome()
    await waitFor(() => {
      expect(mockLoadDraftMetas).toHaveBeenCalled()
    })
  })

  it("shows error state when draft loading fails", async () => {
    mockLoadDraftMetas.mockRejectedValue(new Error("Network error"))
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText(/my documents/i)).toBeInTheDocument()
    })
  })

  it("handles empty drafts list gracefully", async () => {
    mockLoadDraftMetas.mockResolvedValue([])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText(/start with a pre-built template/i)).toBeInTheDocument()
    })
  })

  it("shows new document button for quick start", async () => {
    await renderHome()
    await waitFor(() => {
      const newBtns = screen.getAllByText(/new document/i)
      expect(newBtns.length).toBeGreaterThanOrEqual(1)
    })
  })

  it("enters selection mode with checkboxes and selected count", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
      { id: "d2", title: "Beta Doc", updatedAt: Date.now(), nodeCount: 2 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Select" }))
    const alphaCheckbox = screen.getByRole("checkbox", { name: "Select Alpha Doc" })
    expect(alphaCheckbox).not.toBeChecked()

    await user.click(alphaCheckbox)
    expect(screen.getByRole("checkbox", { name: "Select Alpha Doc" })).toBeChecked()
    expect(screen.getByText("1 selected")).toBeInTheDocument()
  })

  it("select all marks every document and deselect all clears", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
      { id: "d2", title: "Beta Doc", updatedAt: Date.now(), nodeCount: 2 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Select" }))
    await user.click(screen.getByRole("button", { name: "Select all" }))
    expect(screen.getByRole("checkbox", { name: "Select Alpha Doc" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Select Beta Doc" })).toBeChecked()
    expect(screen.getByText("2 selected")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Deselect all" }))
    expect(screen.getByRole("checkbox", { name: "Select Alpha Doc" })).not.toBeChecked()
    expect(screen.getByText("0 selected")).toBeInTheDocument()
  })

  it("done exits selection mode", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Select" }))
    await user.click(screen.getByRole("checkbox", { name: "Select Alpha Doc" }))
    await user.click(screen.getByRole("button", { name: "Done" }))
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
  })

  it("batch deletes selected documents after confirmation", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
      { id: "d2", title: "Beta Doc", updatedAt: Date.now(), nodeCount: 2 },
    ])
    mockDeleteDrafts.mockResolvedValue()
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Select" }))
    await user.click(screen.getByRole("button", { name: "Select all" }))
    await user.click(screen.getAllByRole("button", { name: "Delete (2)" })[0])
    expect(screen.getByText("Delete 2 documents")).toBeInTheDocument()

    await user.click(screen.getAllByRole("button", { name: "Delete (2)" })[1])
    await waitFor(() => {
      expect(mockDeleteDrafts).toHaveBeenCalledWith(["d1", "d2"])
    })
    await waitFor(() => {
      expect(screen.getByText(/start with a pre-built template/i)).toBeInTheDocument()
    })
  })

  it("deletes a single document from the kebab menu", async () => {
    const user = userEvent.setup()
    mockLoadDraftMetas.mockResolvedValue([
      { id: "d1", title: "Alpha Doc", updatedAt: Date.now(), nodeCount: 1 },
    ])
    mockDeleteDrafts.mockResolvedValue()
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Alpha Doc")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Delete" }))
    expect(screen.getByText("Delete document")).toBeInTheDocument()

    await user.click(screen.getAllByRole("button", { name: "Delete" })[1])
    await waitFor(() => {
      expect(mockDeleteDrafts).toHaveBeenCalledWith(["d1"])
    })
  })

  it("renames a document optimistically from the kebab menu", async () => {
    const user = userEvent.setup()
    const original = { id: "d1", title: "Old Name", updatedAt: Date.now(), nodeCount: 1 }
    const renamed = { id: "d1", title: "New Name", updatedAt: Date.now(), nodeCount: 1 }
    mockLoadDraftMetas.mockResolvedValueOnce([original]).mockResolvedValue([renamed])
    vi.mocked(renameDraft).mockResolvedValue()
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Old Name")).toBeInTheDocument()
    })

    await user.click(screen.getAllByRole("button", { name: "Rename" })[0])
    const input = screen.getByPlaceholderText("Document title")
    await user.clear(input)
    await user.type(input, "New Name")
    await user.click(screen.getAllByRole("button", { name: "Rename" })[1])
    await waitFor(() => {
      expect(vi.mocked(renameDraft)).toHaveBeenCalledWith("d1", "New Name")
    })
    await waitFor(() => {
      expect(screen.getByText("New Name")).toBeInTheDocument()
    })
  })

  describe("PDF import", () => {
    function sampleResult(): DocumentImportResult {
      return {
        source: "pdf",
        items: [
          { kind: "paragraph", page: 1, confidence: "high", engine: "text", text: "Imported body text" },
        ],
        title: "Scanned Doc",
        totalPages: 2,
        pages: [
          { number: 1, engine: "vision" },
          { number: 2, engine: "vision" },
        ],
      }
    }

    it("extracts structure and imports the draft after review", async () => {
      await renderHome()
      await waitFor(() => {
        expect(screen.getByText(/my documents/i)).toBeInTheDocument()
      })
      mockImportDocument.mockResolvedValue(sampleResult())
      const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

      fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })

      await waitFor(() => {
        expect(mockImportDocument).toHaveBeenCalledWith(pdf, expect.objectContaining({
          localOcr: true,
        }))
      })
      await waitFor(() => {
        expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument()
      })
      fireEvent.click(screen.getByText("Import as new draft"))

      await waitFor(() => {
        expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Imported "Scanned Doc"')
      })
      expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ to: "/new" }))
      expect(vi.mocked(toast.error)).not.toHaveBeenCalled()
    })

    it("removes a newly saved desktop draft if imported image materialization fails", async () => {
      mockIsDesktop.mockReturnValue(true)
      vi.mocked(saveLocalDocumentV2).mockResolvedValue({ version: 1, filePath: "/tmp/failed-import.underleaf" })
      mockMaterializeImportedPlateImages.mockRejectedValue(new Error("upload failed"))
      await renderHome()
      mockImportDocument.mockResolvedValue(sampleResult())
      const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

      fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })
      await waitFor(() => expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument())
      fireEvent.click(screen.getByText("Import as new draft"))

      await waitFor(() => expect(deleteLocalDocumentV2).toHaveBeenCalledWith("/tmp/failed-import.underleaf"))
    })

    it("rewrites the initial desktop draft instead of creating another file after materialization", async () => {
      mockIsDesktop.mockReturnValue(true)
      vi.mocked(saveLocalDocumentV2).mockResolvedValue({ version: 1, filePath: "/tmp/imported-once.underleaf" })
      await renderHome()
      mockImportDocument.mockResolvedValue(sampleResult())
      const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

      fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })
      await waitFor(() => expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument())
      fireEvent.click(screen.getByText("Import as new draft"))

      await waitFor(() => expect(vi.mocked(saveLocalDocumentV2)).toHaveBeenLastCalledWith(
        expect.any(Object),
        { filePath: "/tmp/imported-once.underleaf" },
      ))
    })

    it("keeps the review dialog open when saving the new draft fails", async () => {
      const { saveDocumentV2 } = await import("@/editor/document/storage")
      vi.mocked(saveDocumentV2).mockRejectedValueOnce(new Error("boom"))
      await renderHome()
      await waitFor(() => {
        expect(screen.getByText(/my documents/i)).toBeInTheDocument()
      })
      mockImportDocument.mockResolvedValue(sampleResult())
      const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

      fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })
      await waitFor(() => {
        expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText("Import as new draft"))
      await waitFor(() => {
        expect(screen.getByText("boom")).toBeInTheDocument()
      })
      // The dialog stays open for a retry instead of silently closing.
      expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument()
      expect(mockNavigate).not.toHaveBeenCalled()
      expect(vi.mocked(toast.success)).not.toHaveBeenCalled()
    })

    it("shows an error when nothing could be extracted", async () => {
      await renderHome()
      await waitFor(() => {
        expect(screen.getByText(/my documents/i)).toBeInTheDocument()
      })
      mockImportDocument.mockResolvedValue({
        source: "pdf",
        items: [],
        title: "Scanned Doc",
        totalPages: 1,
        pages: [{ number: 1, engine: "failed" }],
      })
      const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

      fireEvent.drop(screen.getAllByTestId("sidebar")[0], { dataTransfer: { files: [pdf] } as any })

      await waitFor(() => {
        expect(vi.mocked(toast.error)).toHaveBeenCalledWith("No content could be extracted from this PDF")
      })
      expect(mockNavigate).not.toHaveBeenCalled()
    })
  })

  it("renders template cards with unknown icon values without crashing", async () => {
    mockGetBuiltInTemplates.mockReturnValue([
      { id: "t-custom", name: "Custom Template", description: "Unknown icon template", icon: "custom-unknown-icon" } as any,
    ])
    await renderHome()
    await waitFor(() => {
      expect(screen.getByText("Custom Template")).toBeInTheDocument()
    })
  })
})
