import { describe, it, expect, vi, beforeEach } from "vitest"
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}))

vi.mock("@/components/pdf-fallback-viewer", () => ({
  PdfFallbackViewer: ({ pdfUrl, scale }: any) => <div data-testid="pdf-viewer" data-url={pdfUrl} data-scale={scale} />,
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
  ImageIcon: () => <svg />,
}))

vi.mock("pretty-bytes", () => ({
  default: (b: number) => `${b} bytes`,
}))

import { PdfPreview } from "./pdf-preview"

describe("PdfPreview", () => {
  const defaultProps = {
    pdfUrl: null,
    isCompiling: false,
    compileKey: 0,
    error: null,
    onCompile: vi.fn(),
    title: "Test Document",
  }

  beforeEach(() => {
    vi.clearAllMocks()
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(new Blob(["pdf"])) })
  })

  it("displays compile button", () => {
    render(<PdfPreview {...defaultProps} />)
    expect(screen.getByText("Compile")).toBeInTheDocument()
  })

  it("calls onCompile when compile button clicked", async () => {
    const user = userEvent.setup()
    const onCompile = vi.fn()
    render(<PdfPreview {...defaultProps} onCompile={onCompile} />)
    await user.click(screen.getByText("Compile"))
    expect(onCompile).toHaveBeenCalledOnce()
  })

  it("shows 'Compiling...' when isCompiling", () => {
    render(<PdfPreview {...defaultProps} isCompiling />)
    expect(screen.getByText("Compiling...")).toBeInTheDocument()
  })

  it("disables compile button while compiling", () => {
    render(<PdfPreview {...defaultProps} isCompiling />)
    expect(screen.getByText("Compiling...")).toBeDisabled()
  })

  it("shows placeholder when no pdfUrl and not compiling", () => {
    vi.useFakeTimers()
    render(<PdfPreview {...defaultProps} error={null} isCompiling={false} />)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(screen.getByText("Generate PDF")).toBeInTheDocument()
    vi.useRealTimers()
  })

  it("shows error state when error is provided", () => {
    render(<PdfPreview {...defaultProps} error="Syntax error at line 5" />)
    expect(screen.getByText("Compilation failed")).toBeInTheDocument()
    expect(screen.getByText("Syntax error at line 5")).toBeInTheDocument()
  })

  it("shows culprits when provided with error", () => {
    const culprits = [
      { blockId: "b1", blockName: "Section 1", blockType: "section", error: "Missing content" },
      { blockId: "b2", blockName: undefined, blockType: "code", error: "Syntax error" },
    ]
    render(<PdfPreview {...defaultProps} error="Errors found" culprits={culprits} />)
    expect(screen.getByText("2 blocks with errors:")).toBeInTheDocument()
    expect(screen.getByText("Section 1")).toBeInTheDocument()
    expect(screen.getByText(": Missing content")).toBeInTheDocument()
  })

  it("shows retry button when error and onCompile provided", () => {
    render(<PdfPreview {...defaultProps} error="Error" onCompile={vi.fn()} />)
    expect(screen.getByText("Compile")).toBeInTheDocument()
  })

  it("shows 'Fix with AI' button when onFixWithAi provided", () => {
    render(<PdfPreview {...defaultProps} error="Error" onFixWithAi={vi.fn()} />)
    expect(screen.getByText("Fix with AI")).toBeInTheDocument()
  })

  it("disables 'Fix with AI' while ai fixing", () => {
    render(<PdfPreview {...defaultProps} error="Error" onFixWithAi={vi.fn()} isAiFixing />)
    expect(screen.getByText("Fixing with AI...")).toBeInTheDocument()
  })

  it("renders pdf viewer when pdfUrl is provided", () => {
    render(<PdfPreview {...defaultProps} pdfUrl="blob:test-pdf" />)
    expect(screen.getByTestId("pdf-viewer")).toBeInTheDocument()
    expect(screen.getByTestId("pdf-viewer")).toHaveAttribute("data-url", "blob:test-pdf")
  })

  it("download button is disabled when no pdfUrl", () => {
    render(<PdfPreview {...defaultProps} />)
    expect(screen.getByTitle("Download PDF")).toBeDisabled()
  })

  it("download button is enabled when pdfUrl present", () => {
    render(<PdfPreview {...defaultProps} pdfUrl="blob:test" />)
    expect(screen.getByTitle(/download.*pdf/i)).not.toBeDisabled()
  })

  it("shows logs tab when diagnostics are present", () => {
    const diagnostics = [{ severity: "error" as const, message: "Test error" }]
    render(<PdfPreview {...defaultProps} diagnostics={diagnostics} elapsedMs={100} />)
    expect(screen.getByText("Logs")).toBeInTheDocument()
    expect(screen.getByText("PDF")).toBeInTheDocument()
  })

  it("switches to logs tab when clicked", async () => {
    const user = userEvent.setup()
    const diagnostics = [{ severity: "error" as const, message: "Test" }]
    render(<PdfPreview {...defaultProps} diagnostics={diagnostics} elapsedMs={100} />)
    await user.click(screen.getByText("Logs"))
    expect(screen.getByTestId("compile-logs")).toBeInTheDocument()
  })

  it("zoom controls are shown when hasLogs and zoomControls are present", () => {
    const diagnostics = [{ severity: "error" as const, message: "Test" }]
    render(<PdfPreview {...defaultProps} diagnostics={diagnostics} pdfUrl="blob:test" />)
    expect(screen.getByTitle("Reset zoom")).toBeInTheDocument()
  })

  it("zoom in increases zoom", async () => {
    const user = userEvent.setup()
    const diagnostics = [{ severity: "error" as const, message: "Test" }]
    render(<PdfPreview {...defaultProps} diagnostics={diagnostics} pdfUrl="blob:test" />)
    const resetBtn = screen.getByTitle("Reset zoom")
    expect(resetBtn.textContent).toContain("100")
    await user.click(screen.getByTitle("Zoom in"))
    expect(resetBtn.textContent).toContain("125")
  })

  it("zoom out decreases zoom", async () => {
    const user = userEvent.setup()
    const diagnostics = [{ severity: "error" as const, message: "Test" }]
    render(<PdfPreview {...defaultProps} diagnostics={diagnostics} pdfUrl="blob:test" />)
    await user.click(screen.getByTitle("Zoom out"))
    const resetBtn = screen.getByTitle("Reset zoom")
    expect(resetBtn.textContent).toContain("80")
  })

  it("zoom reset returns to 100%", async () => {
    const user = userEvent.setup()
    const diagnostics = [{ severity: "error" as const, message: "Test" }]
    render(<PdfPreview {...defaultProps} diagnostics={diagnostics} pdfUrl="blob:test" />)
    await user.click(screen.getByTitle("Zoom in"))
    await user.click(screen.getByTitle("Zoom in"))
    await user.click(screen.getByTitle("Reset zoom"))
    expect(screen.getByTitle("Reset zoom").textContent).toContain("100")
  })

  it("zoom in is disabled at max zoom", async () => {
    const user = userEvent.setup()
    const diagnostics = [{ severity: "error" as const, message: "Test" }]
    render(<PdfPreview {...defaultProps} diagnostics={diagnostics} pdfUrl="blob:test" />)
    // Click zoom in until max
    for (let i = 0; i < 10; i++) {
      await user.click(screen.getByTitle("Zoom in"))
    }
    expect(screen.getByTitle("Zoom in")).toBeDisabled()
  })

  it("zoom out is disabled at min zoom", async () => {
    const user = userEvent.setup()
    const diagnostics = [{ severity: "error" as const, message: "Test" }]
    render(<PdfPreview {...defaultProps} diagnostics={diagnostics} pdfUrl="blob:test" />)
    for (let i = 0; i < 10; i++) {
      await user.click(screen.getByTitle("Zoom out"))
    }
    expect(screen.getByTitle("Zoom out")).toBeDisabled()
  })

  it("image compression toggle is shown", () => {
    render(<PdfPreview {...defaultProps} imageCompression={{ enabled: false }} onImageCompressionChange={vi.fn()} />)
    expect(screen.getByText("Compress")).toBeInTheDocument()
  })

  it("image compression shows enabled state", () => {
    render(<PdfPreview {...defaultProps} imageCompression={{ enabled: true, level: 50 }} onImageCompressionChange={vi.fn()} />)
    expect(screen.getByText("Compress")).toBeInTheDocument()
  })
})
