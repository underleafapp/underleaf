import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { render } from "@testing-library/react"
import { vi } from "vitest"

const homeMocks = vi.hoisted(() => ({
  mockIsDesktop: vi.fn(() => false),
  mockMaterializeImportedPlateImages: vi.fn(),
  mockNavigate: vi.fn(),
  mockCompleteImportReview: vi.fn(),
}))

export const mockIsDesktop = homeMocks.mockIsDesktop
export const mockMaterializeImportedPlateImages = homeMocks.mockMaterializeImportedPlateImages
export const mockNavigate = homeMocks.mockNavigate
export const mockCompleteImportReview = homeMocks.mockCompleteImportReview

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: any) => ({ options }),
  useNavigate: () => homeMocks.mockNavigate,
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

vi.mock("@/lib/desktop-env", () => ({ isDesktop: homeMocks.mockIsDesktop }))

vi.mock("@/lib/import-model-to-plate", () => ({
  importModelToPlateValue: vi.fn(() => [{ id: "imported", type: "p", children: [{ text: "Imported" }] }]),
  materializeImportedPlateImages: homeMocks.mockMaterializeImportedPlateImages,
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

vi.mock("@/features/home/complete-import-review", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/home/complete-import-review")>()
  homeMocks.mockCompleteImportReview.mockImplementation(actual.completeImportReview)
  return { ...actual, completeImportReview: homeMocks.mockCompleteImportReview }
})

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

vi.mock("@/features/navigation/app-sidebar", () => ({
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
import {
  deleteLocalDocumentV2,
  saveLocalDocumentV2,
} from "@/editor/document/storage"

export const mockImportDocument = vi.mocked(importDocument)
export const mockUseAuth = vi.mocked(useAuth)
export const mockLoadDraftMetas = vi.mocked(loadDraftMetas)
export const mockLoadDraftPreview = vi.mocked(loadDraftPreview)
export const mockDeleteDrafts = vi.mocked(deleteDrafts)
export const mockGetBuiltInTemplates = vi.mocked(getBuiltInTemplates)
export const mockListMarketplaceTemplates = vi.mocked(listMarketplaceTemplates)
export const mockRenameDraft = vi.mocked(renameDraft)
export const mockSaveLocalDocumentV2 = vi.mocked(saveLocalDocumentV2)
export const mockDeleteLocalDocumentV2 = vi.mocked(deleteLocalDocumentV2)
export const mockToast = vi.mocked(toast)

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
})

export const Wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)

export function resetHomeTestState() {
  vi.clearAllMocks()
  queryClient.clear()
  mockUseAuth.mockReturnValue({ user: { id: "u1", email: "test@test.com", name: "Test", plan: "free" }, isLoading: false, userPlan: "free", effectiveUserId: "u1" } as any)
  mockLoadDraftMetas.mockResolvedValue([])
  mockLoadDraftPreview.mockResolvedValue({ items: [] })
  mockGetBuiltInTemplates.mockReturnValue([])
  mockListMarketplaceTemplates.mockResolvedValue({ templates: [], nextCursor: null })
  mockIsDesktop.mockReturnValue(false)
  mockMaterializeImportedPlateImages.mockResolvedValue([])
}

export async function renderHome() {
  const mod = await import("./home")
  const Component = mod.Route.options.component as React.ComponentType
  return render(<Wrapper><Component /></Wrapper>)
}
