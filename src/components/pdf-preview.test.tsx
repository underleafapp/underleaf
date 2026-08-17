import { describe, it, expect, vi, beforeEach } from "vitest"
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useCompileStore } from "@/lib/compile-store"

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}))

vi.mock("@/components/pdf-viewer", () => ({
  PdfViewer: ({ pdfUrl, scale, onDocumentReady }: any) => (
    <div data-testid="pdf-viewer" data-url={pdfUrl} data-scale={scale} data-ready={typeof onDocumentReady === "function" ? "yes" : "no"} />
  ),
}))

vi.mock("@/components/compile-logs", () => ({
  CompileLogs: () => <div data-testid="compile-logs" />,
}))

vi.mock("@/components/dot-grid-spotlight", () => ({
  DotGridSpotlight: () => <div data-testid="dot-grid" />,
}))

vi.mock("motion/react", () => ({
  motion: {
    div: ({ children, ...props }: any) => {
      const { initial, exit, transition, animate, ...rest } = props
      return <div {...rest}>{children}</div>
    },
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}))

vi.mock("@phosphor-icons/react", () => ({
  FileTextIcon: () => <svg data-testid="file-text" />,
  WarningCircleIcon: () => <svg data-testid="warning" />,
  PlayIcon: () => <svg data-testid="play" />,
  DownloadSimpleIcon: () => <svg data-testid="download" />,
  MagnifyingGlassPlusIcon: () => <svg data-testid="zoom-in" />,
  MagnifyingGlassMinusIcon: () => <svg data-testid="zoom-out" />,
  SpinnerGapIcon: () => <svg data-testid="spinner" />,
  CursorIcon: () => <svg data-testid="cursor" />,
  ArrowCounterClockwiseIcon: () => <svg />,
  ArrowSquareOutIcon: () => <svg data-testid="full-size" />,
  CaretDownIcon: () => <svg data-testid="caret-down" />,
  ImageIcon: () => <svg />,
}))

vi.mock("pretty-bytes", () => ({
  default: (b: number) => `${b} bytes`,
}))

import { PdfPreview } from "./pdf-preview"

function resetCompileStore(overrides: Record<string, unknown> = {}) {
  useCompileStore.setState({
    pdfUrl: null,
    compileKey: 0,
    error: null,
    culprits: null,
    compileDiagnostics: [],
    compileElapsedMs: 0,
    isCompiling: false,
    isAiFixing: false,
    proposedFixes: null,
    globalFixError: null,
    engineStatus: "idle",
    engineProgress: null,
    ...overrides,
  })
}

describe("PdfPreview", () => {
  const defaultProps = {
    onCompile: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    resetCompileStore()
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(new Blob(["pdf"])) })
  })

  it("displays compile button in sheet mode", () => {
    render(<PdfPreview {...defaultProps} sheet />)
    expect(screen.getByText("Compile")).toBeInTheDocument()
  })

  it("calls onCompile when compile button clicked", async () => {
    const user = userEvent.setup()
    const onCompile = vi.fn()
    render(<PdfPreview {...defaultProps} onCompile={onCompile} sheet />)
    await user.click(screen.getByText("Compile"))
    expect(onCompile).toHaveBeenCalledOnce()
  })

  it("shows 'Compiling...' when isCompiling", () => {
    resetCompileStore({ isCompiling: true })
    render(<PdfPreview {...defaultProps} sheet />)
    expect(screen.getByText("Compiling...")).toBeInTheDocument()
  })

  it("shows engine download progress when the engine is still loading", () => {
    resetCompileStore({ isCompiling: true, engineStatus: "loading", engineProgress: 0.42 })
    render(<PdfPreview {...defaultProps} sheet />)
    expect(screen.getByText("Preparing…")).toBeInTheDocument()
    expect(screen.getByText(/Preparing PDF engine… 42%/)).toBeInTheDocument()
  })

  it("disables compile button while compiling", () => {
    resetCompileStore({ isCompiling: true })
    render(<PdfPreview {...defaultProps} sheet />)
    expect(screen.getByText("Compiling...")).toBeDisabled()
  })

  it("shows placeholder when no pdfUrl and not compiling", () => {
    vi.useFakeTimers()
    render(<PdfPreview {...defaultProps} />)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(screen.getByText("Generate PDF")).toBeInTheDocument()
    vi.useRealTimers()
  })

  it("shows error state when error is provided", () => {
    resetCompileStore({ error: "Syntax error at line 5" })
    render(<PdfPreview {...defaultProps} />)
    expect(screen.getByText("Compilation failed")).toBeInTheDocument()
    expect(screen.getByText("Syntax error at line 5")).toBeInTheDocument()
  })

  it("shows culprits when provided with error", () => {
    const culprits = [
      { blockId: "b1", blockName: "Section 1", blockType: "section", error: "Missing content" },
      { blockId: "b2", blockName: undefined, blockType: "code", error: "Syntax error" },
    ]
    resetCompileStore({ error: "Errors found", culprits })
    render(<PdfPreview {...defaultProps} />)
    expect(screen.getByText("2 blocks with errors:")).toBeInTheDocument()
    expect(screen.getByText("Section 1")).toBeInTheDocument()
    expect(screen.getByText(": Missing content")).toBeInTheDocument()
  })

  it("shows retry button when error and onCompile provided", () => {
    resetCompileStore({ error: "Error" })
    render(<PdfPreview {...defaultProps} onCompile={vi.fn()} />)
    expect(screen.getByTitle(/retry/i)).toBeInTheDocument()
  })

  it("shows 'Fix with AI' button when onFixWithAi provided", () => {
    resetCompileStore({ error: "Error" })
    render(<PdfPreview {...defaultProps} onFixWithAi={vi.fn()} />)
    expect(screen.getByText("Fix with AI")).toBeInTheDocument()
  })

  it("disables 'Fix with AI' while ai fixing", () => {
    resetCompileStore({ error: "Error", isAiFixing: true })
    render(<PdfPreview {...defaultProps} onFixWithAi={vi.fn()} />)
    expect(screen.getByText("Fixing with AI...")).toBeInTheDocument()
  })

  it("renders pdf viewer when pdfUrl is provided", async () => {
    resetCompileStore({ pdfUrl: "blob:test-pdf" })
    render(<PdfPreview {...defaultProps} />)
    expect(await screen.findByTestId("pdf-viewer")).toBeInTheDocument()
    expect(screen.getByTestId("pdf-viewer")).toHaveAttribute("data-url", "blob:test-pdf")
  })

  it("forwards onPreviewReady to the pdf viewer", async () => {
    resetCompileStore({ pdfUrl: "blob:test-pdf" })
    render(<PdfPreview {...defaultProps} onPreviewReady={vi.fn()} />)
    expect(await screen.findByTestId("pdf-viewer")).toHaveAttribute("data-ready", "yes")
  })

  it("does not pass onPreviewReady to the pdf viewer when not provided", async () => {
    resetCompileStore({ pdfUrl: "blob:test-pdf" })
    render(<PdfPreview {...defaultProps} />)
    expect(await screen.findByTestId("pdf-viewer")).toHaveAttribute("data-ready", "no")
  })

  it("shows logs link when diagnostics are present", () => {
    resetCompileStore({ compileDiagnostics: [{ severity: "error" as const, message: "Test error" }] })
    render(<PdfPreview {...defaultProps} />)
    expect(screen.getByText("1 issue")).toBeInTheDocument()
  })

  it("switches to logs view when issues link clicked", async () => {
    const user = userEvent.setup()
    resetCompileStore({ compileDiagnostics: [{ severity: "error" as const, message: "Test" }] })
    render(<PdfPreview {...defaultProps} />)
    await user.click(screen.getByText("1 issue"))
    expect(screen.getByTestId("compile-logs")).toBeInTheDocument()
  })

  it("zoom controls are shown when hasLogs and zoomControls are present", () => {
    resetCompileStore({ compileDiagnostics: [{ severity: "error" as const, message: "Test" }], pdfUrl: "blob:test" })
    render(<PdfPreview {...defaultProps} />)
    expect(screen.getByTitle("Reset zoom")).toBeInTheDocument()
  })

  it("zoom in increases zoom", async () => {
    const user = userEvent.setup()
    resetCompileStore({ compileDiagnostics: [{ severity: "error" as const, message: "Test" }], pdfUrl: "blob:test" })
    render(<PdfPreview {...defaultProps} />)
    const resetBtn = screen.getByTitle("Reset zoom")
    expect(resetBtn.textContent).toContain("100")
    await user.click(screen.getByTitle("Zoom in"))
    expect(resetBtn.textContent).toContain("125")
  })

  it("zoom out decreases zoom", async () => {
    const user = userEvent.setup()
    resetCompileStore({ compileDiagnostics: [{ severity: "error" as const, message: "Test" }], pdfUrl: "blob:test" })
    render(<PdfPreview {...defaultProps} />)
    await user.click(screen.getByTitle("Zoom out"))
    const resetBtn = screen.getByTitle("Reset zoom")
    expect(resetBtn.textContent).toContain("80")
  })

  it("zoom reset returns to 100%", async () => {
    const user = userEvent.setup()
    resetCompileStore({ compileDiagnostics: [{ severity: "error" as const, message: "Test" }], pdfUrl: "blob:test" })
    render(<PdfPreview {...defaultProps} />)
    await user.click(screen.getByTitle("Zoom in"))
    await user.click(screen.getByTitle("Zoom in"))
    await user.click(screen.getByTitle("Reset zoom"))
    expect(screen.getByTitle("Reset zoom").textContent).toContain("100")
  })

  it("zoom in is disabled at max zoom", async () => {
    const user = userEvent.setup()
    resetCompileStore({ compileDiagnostics: [{ severity: "error" as const, message: "Test" }], pdfUrl: "blob:test" })
    render(<PdfPreview {...defaultProps} />)
    for (let i = 0; i < 10; i++) {
      await user.click(screen.getByTitle("Zoom in"))
    }
    expect(screen.getByTitle("Zoom in")).toBeDisabled()
  })

  it("zoom out is disabled at min zoom", async () => {
    const user = userEvent.setup()
    resetCompileStore({ compileDiagnostics: [{ severity: "error" as const, message: "Test" }], pdfUrl: "blob:test" })
    render(<PdfPreview {...defaultProps} />)
    for (let i = 0; i < 10; i++) {
      await user.click(screen.getByTitle("Zoom out"))
    }
    expect(screen.getByTitle("Zoom out")).toBeDisabled()
  })

  it("hides full-size preview button when onOpenFullSize is not provided", () => {
    render(<PdfPreview {...defaultProps} />)
    expect(screen.queryByTestId("full-size")).not.toBeInTheDocument()
  })

  it("calls onOpenFullSize when full-size preview button clicked", async () => {
    const user = userEvent.setup()
    const onOpenFullSize = vi.fn()
    render(<PdfPreview {...defaultProps} onOpenFullSize={onOpenFullSize} />)
    await user.click(screen.getByTitle("Open full-size preview in a new tab"))
    expect(onOpenFullSize).toHaveBeenCalledOnce()
  })

})
