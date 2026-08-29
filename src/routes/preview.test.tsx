import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { PreviewPage } from "./preview"
import { submitCompile } from "@/lib/api"
import { CompileError } from "@/lib/typst"

const { mockLoadFn, mockLoadV2Fn, mockCompilePlateToPdf, mockDownloadBlob, mockUseAuth, mockSignInDialog, mockAnalytics } = vi.hoisted(() => ({
  mockLoadFn: vi.fn(),
  mockLoadV2Fn: vi.fn(),
  mockCompilePlateToPdf: vi.fn(),
  mockDownloadBlob: vi.fn(),
  mockUseAuth: vi.fn(),
  mockSignInDialog: vi.fn(),
  mockAnalytics: { previewFullSizeDownloaded: vi.fn(), downloadSignInRequired: vi.fn(), compileFailed: vi.fn() },
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: any) => ({
    options: {
      ...options,
      component: () => <div data-testid="preview-route" />,
    },
  }),
  useNavigate: () => vi.fn(),
  Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
  lazyRouteComponent: (fn: any) => fn,
}))

vi.mock("@/lib/storage-adapter", () => ({
  getStorage: () => ({ load: mockLoadFn }),
  downloadBlob: mockDownloadBlob,
}))

vi.mock("@/editor/document/storage", () => ({
  loadDocumentV2: mockLoadV2Fn,
}))

vi.mock("@/editor/export/typst/compile", () => ({
  compilePlateToPdf: mockCompilePlateToPdf,
}))

vi.mock("@/lib/api", () => ({
  submitCompile: vi.fn(),
  warmTypst: vi.fn(),
}))

vi.mock("@/lib/typst", () => ({
  CompileError: class CompileError extends Error {
    public readonly details?: string
    constructor(message: string, opts?: { details?: string }) {
      super(message)
      this.name = "CompileError"
      this.details = opts?.details
    }
  },
}))

vi.mock("@/components/pdf-viewer", () => ({
  PdfViewer: ({ pdfUrl, scale }: any) => <div data-testid="pdf-viewer" data-url={pdfUrl} data-scale={scale} />,
}))

vi.mock("@/lib/analytics", () => ({
  Analytics: mockAnalytics,
}))

vi.mock("@/lib/auth", () => ({
  useAuth: mockUseAuth,
}))

vi.mock("@/components/sign-in-dialog", () => ({
  SignInDialog: (props: any) => {
    mockSignInDialog(props)
    return null
  },
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/lib/sentry", () => ({
  captureSentryException: vi.fn(),
}))

const mockSubmitCompile = vi.mocked(submitCompile)
const testDraft = {
  title: "Test Document",
  pdfOptions: { pageNumbers: true, margin: "normal", paperSize: "a4" },
  blocks: [{ id: "b1", type: "section", data: { heading: "", content: "Hello" } }],
  variables: [],
}

const testV2Document = {
  version: 2,
  id: "draft-1",
  title: "Test Document",
  content: [{ id: "b1", type: "p", children: [{ text: "Hello" }] }],
  variables: [],
  publishing: { pageNumbers: true, margin: "normal" as const },
  createdAt: "2026-08-28T00:00:00.000Z",
  updatedAt: "2026-08-28T00:00:00.000Z",
}

describe("PreviewPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    URL.createObjectURL = vi.fn(() => "blob:mock")
    URL.revokeObjectURL = vi.fn()
    mockLoadV2Fn.mockResolvedValue({ ok: true, document: testV2Document, cloudVersion: 1 })
    mockCompilePlateToPdf.mockResolvedValue({
      pdf: new Uint8Array([37, 80, 68, 70]),
      source: "",
      sourceMap: [],
      diagnostics: [],
    })
    mockLoadFn.mockResolvedValue(testDraft)
    mockSubmitCompile.mockResolvedValue({
      pdf: new Uint8Array([37, 80, 68, 70]),
      diagnostics: [],
      elapsedMs: 10,
      initWaitMs: 0,
      engineWasReady: true,
    })
    mockUseAuth.mockReturnValue({ user: { id: "u1", email: "test@test.com", plan: "free" } })
  })

  it("shows error state when no draft id is provided", () => {
    render(<PreviewPage />)
    expect(screen.getByText("No document specified")).toBeInTheDocument()
    expect(mockLoadFn).not.toHaveBeenCalled()
  })

  it("loads the draft and renders the compiled PDF", async () => {
    render(<PreviewPage draftId="draft-1" />)
    const viewer = await screen.findByTestId("pdf-viewer")
    expect(mockLoadV2Fn).toHaveBeenCalledWith("draft-1")
    expect(mockCompilePlateToPdf).toHaveBeenCalledWith(
      testV2Document.content,
      {
        publishing: testV2Document.publishing,
        variables: testV2Document.variables,
      },
    )
    expect(viewer).toHaveAttribute("data-url", "blob:mock")
    expect(screen.getByText("Test Document")).toBeInTheDocument()
  })

  it("falls back to legacy compiler when draft has legacy format", async () => {
    mockLoadV2Fn.mockResolvedValue({ ok: false, reason: "legacy-format" })
    mockLoadFn.mockResolvedValue(testDraft)
    render(<PreviewPage draftId="legacy-1" />)
    const viewer = await screen.findByTestId("pdf-viewer")
    expect(mockLoadFn).toHaveBeenCalledWith("legacy-1")
    expect(mockSubmitCompile).toHaveBeenCalledWith(
      "Test Document",
      testDraft.blocks,
      testDraft.pdfOptions,
      testDraft.variables,
    )
    expect(viewer).toHaveAttribute("data-url", "blob:mock")
    expect(screen.getByText("Test Document")).toBeInTheDocument()
  })

  it("shows document-not-found state when the draft is missing", async () => {
    mockLoadV2Fn.mockResolvedValue({ ok: false, reason: "not-found" })
    render(<PreviewPage draftId="missing" />)
    expect(await screen.findByText("Document not found")).toBeInTheDocument()
    expect(mockCompilePlateToPdf).not.toHaveBeenCalled()
  })

  it("shows the compile error message and details", async () => {
    mockCompilePlateToPdf.mockRejectedValue(
      new CompileError("Typst compilation failed", { details: "line 3: expected '}'" }),
    )
    render(<PreviewPage draftId="draft-1" />)
    expect(await screen.findByText("Compilation failed")).toBeInTheDocument()
    expect(screen.getByText("Typst compilation failed")).toBeInTheDocument()
    expect(screen.getByText("line 3: expected '}'")).toBeInTheDocument()
    expect(mockAnalytics.compileFailed).toHaveBeenCalledWith("internal", {
      durationMs: undefined,
      message: "Typst compilation failed",
      errorCount: 0,
    })
  })

  it("shows a generic error when loading fails", async () => {
    mockLoadV2Fn.mockResolvedValue({ ok: false, reason: "network", message: "Network error" })
    render(<PreviewPage draftId="draft-1" />)
    expect(await screen.findByText("Failed to load preview")).toBeInTheDocument()
    expect(screen.getByText("Network error")).toBeInTheDocument()
  })

  it("retries after a failed load", async () => {
    const user = userEvent.setup()
    mockLoadV2Fn
      .mockResolvedValueOnce({ ok: false, reason: "network", message: "Network error" })
      .mockResolvedValueOnce({ ok: true, document: testV2Document, cloudVersion: 1 })
    render(<PreviewPage draftId="draft-1" />)
    expect(await screen.findByText("Failed to load preview")).toBeInTheDocument()
    await user.click(screen.getByTitle("Retry"))
    expect(await screen.findByTestId("pdf-viewer")).toBeInTheDocument()
    expect(mockLoadV2Fn).toHaveBeenCalledTimes(2)
  })

  it("recompiles from the latest saved draft when Recompile is clicked", async () => {
    const user = userEvent.setup()
    const updatedDocument = { ...testV2Document, title: "Updated Document" }
    mockLoadV2Fn
      .mockResolvedValueOnce({ ok: true, document: testV2Document, cloudVersion: 1 })
      .mockResolvedValueOnce({ ok: true, document: updatedDocument, cloudVersion: 2 })
    render(<PreviewPage draftId="draft-1" />)
    await screen.findByTestId("pdf-viewer")
    await user.click(screen.getByTitle("Recompile preview"))
    expect(await screen.findByText("Updated Document")).toBeInTheDocument()
    expect(mockLoadV2Fn).toHaveBeenCalledTimes(2)
    expect(mockLoadV2Fn).toHaveBeenLastCalledWith("draft-1")
    expect(mockCompilePlateToPdf).toHaveBeenCalledTimes(2)
  })

  it("downloads the PDF when signed in", async () => {
    const user = userEvent.setup()
    render(<PreviewPage draftId="draft-1" />)
    await screen.findByTestId("pdf-viewer")
    await user.click(screen.getByRole("button", { name: "Download" }))
    expect(mockDownloadBlob).toHaveBeenCalledWith(expect.any(Blob), "Test_Document.pdf")
    expect(mockAnalytics.previewFullSizeDownloaded).toHaveBeenCalled()
    expect(mockSignInDialog).not.toHaveBeenCalledWith(expect.objectContaining({ open: true }))
  })

  it("asks signed-out users to sign in instead of downloading", async () => {
    const user = userEvent.setup()
    mockUseAuth.mockReturnValue({ user: null })
    render(<PreviewPage draftId="draft-1" />)
    await screen.findByTestId("pdf-viewer")
    await user.click(screen.getByRole("button", { name: "Download" }))
    expect(mockSignInDialog).toHaveBeenCalledWith(expect.objectContaining({ open: true, title: "Sign in to download" }))
    expect(mockAnalytics.downloadSignInRequired).toHaveBeenCalled()
    expect(mockDownloadBlob).not.toHaveBeenCalled()
    expect(mockAnalytics.previewFullSizeDownloaded).not.toHaveBeenCalled()
  })

  it("hides the retry button when no draft id is provided", () => {
    render(<PreviewPage />)
    expect(screen.getByText("No document specified")).toBeInTheDocument()
    expect(screen.queryByTitle("Retry")).not.toBeInTheDocument()
  })
})
