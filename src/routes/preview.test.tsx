import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { PreviewPage } from "./preview"
import { submitCompile } from "@/lib/api"
import { CompileError } from "@/lib/typst"

const { mockLoadFn, mockDownloadBlob } = vi.hoisted(() => ({
  mockLoadFn: vi.fn(),
  mockDownloadBlob: vi.fn(),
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
  Analytics: { previewFullSizeDownloaded: vi.fn() },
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

describe("PreviewPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    URL.createObjectURL = vi.fn(() => "blob:mock")
    URL.revokeObjectURL = vi.fn()
    mockLoadFn.mockResolvedValue(testDraft)
    mockSubmitCompile.mockResolvedValue({
      pdf: new Uint8Array([37, 80, 68, 70]),
      diagnostics: [],
      elapsedMs: 10,
    })
  })

  it("shows error state when no draft id is provided", () => {
    render(<PreviewPage />)
    expect(screen.getByText("No document specified")).toBeInTheDocument()
    expect(mockLoadFn).not.toHaveBeenCalled()
  })

  it("loads the draft and renders the compiled PDF", async () => {
    render(<PreviewPage draftId="draft-1" />)
    const viewer = await screen.findByTestId("pdf-viewer")
    expect(mockLoadFn).toHaveBeenCalledWith("draft-1")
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
    mockLoadFn.mockResolvedValue(null)
    render(<PreviewPage draftId="missing" />)
    expect(await screen.findByText("Document not found")).toBeInTheDocument()
    expect(mockSubmitCompile).not.toHaveBeenCalled()
  })

  it("shows the compile error message and details", async () => {
    mockSubmitCompile.mockRejectedValue(
      new CompileError("Typst compilation failed", { details: "line 3: expected '}'" }),
    )
    render(<PreviewPage draftId="draft-1" />)
    expect(await screen.findByText("Compilation failed")).toBeInTheDocument()
    expect(screen.getByText("Typst compilation failed")).toBeInTheDocument()
    expect(screen.getByText("line 3: expected '}'")).toBeInTheDocument()
  })

  it("shows a generic error when loading fails", async () => {
    mockLoadFn.mockRejectedValue(new Error("Network error"))
    render(<PreviewPage draftId="draft-1" />)
    expect(await screen.findByText("Failed to load preview")).toBeInTheDocument()
    expect(screen.getByText("Network error")).toBeInTheDocument()
  })

  it("retries after a failed load", async () => {
    const user = userEvent.setup()
    mockLoadFn
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(testDraft)
    render(<PreviewPage draftId="draft-1" />)
    expect(await screen.findByText("Failed to load preview")).toBeInTheDocument()
    await user.click(screen.getByTitle("Retry"))
    expect(await screen.findByTestId("pdf-viewer")).toBeInTheDocument()
    expect(mockLoadFn).toHaveBeenCalledTimes(2)
  })

  it("recompiles from the latest saved draft when Recompile is clicked", async () => {
    const user = userEvent.setup()
    const updatedDraft = { ...testDraft, title: "Updated Document" }
    mockLoadFn.mockResolvedValueOnce(testDraft).mockResolvedValueOnce(updatedDraft)
    render(<PreviewPage draftId="draft-1" />)
    await screen.findByTestId("pdf-viewer")
    await user.click(screen.getByTitle("Recompile preview"))
    expect(await screen.findByText("Updated Document")).toBeInTheDocument()
    expect(mockLoadFn).toHaveBeenCalledTimes(2)
    expect(mockLoadFn).toHaveBeenLastCalledWith("draft-1")
    expect(mockSubmitCompile).toHaveBeenCalledTimes(2)
  })

  it("hides the retry button when no draft id is provided", () => {
    render(<PreviewPage />)
    expect(screen.getByText("No document specified")).toBeInTheDocument()
    expect(screen.queryByTitle("Retry")).not.toBeInTheDocument()
  })
})
