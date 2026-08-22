import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { DownloadDialog } from "./download-dialog"
import { useDraftStore } from "@/lib/draft-store"

const { mockCompileToPdf } = vi.hoisted(() => ({ mockCompileToPdf: vi.fn() }))

vi.mock("@/lib/typst", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/typst")>()
  return {
    ...actual,
    compileToPdf: mockCompileToPdf,
  }
})

vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
  Document: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Page: () => <div data-testid="pdf-page" />,
}))

vi.mock("@/lib/analytics", () => ({
  Analytics: { pdfOptionChanged: vi.fn() },
}))

const baseProps = {
  open: true,
  onOpenChange: vi.fn(),
  onDownload: vi.fn(),
  disabled: false,
}

function seedStore(pdfOptions: Record<string, unknown> = {}) {
  useDraftStore.getState().setPdfOptions(pdfOptions as any)
}

beforeEach(() => {
  vi.clearAllMocks()
  mockCompileToPdf.mockResolvedValue({ pdf: new Uint8Array([1, 2, 3]), diagnostics: [], elapsedMs: 1 })
})

afterEach(() => {
  cleanup()
})

describe("DownloadDialog", () => {
  it("renders the export title and cover section", () => {
    render(<DownloadDialog {...baseProps} />)
    expect(screen.getByText("Export PDF")).toBeInTheDocument()
    expect(screen.getByText("Cover Page")).toBeInTheDocument()
    expect(screen.getByText("Image Compression")).toBeInTheDocument()
  })

  it("cover toggle is off by default and enabling it writes to the store", async () => {
    const user = userEvent.setup()
    render(<DownloadDialog {...baseProps} />)
    const switches = screen.getAllByRole("switch")
    await user.click(switches[0])
    expect(useDraftStore.getState().pdfOptions.coverPage?.enabled).toBe(true)
  })

  it("shows cover fields when enabled and hides them when disabled", async () => {
    const user = userEvent.setup()
    seedStore({ coverPage: { enabled: true, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] } })
    render(<DownloadDialog {...baseProps} />)
    expect(screen.getByLabelText("Title")).toBeInTheDocument()

    await user.click(screen.getAllByRole("switch")[0])
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument()
    expect(useDraftStore.getState().pdfOptions.coverPage?.enabled).toBe(false)
  })

  it("persists typed cover fields into the draft store", async () => {
    const user = userEvent.setup()
    seedStore({ coverPage: { enabled: true, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] } })
    render(<DownloadDialog {...baseProps} />)
    await user.type(screen.getByLabelText("Title"), "Thesis")
    expect(useDraftStore.getState().pdfOptions.coverPage?.title).toBe("Thesis")
  })

  it("compiles a debounced preview when the cover config changes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      seedStore({ coverPage: { enabled: true, title: "A", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] } })
      render(<DownloadDialog {...baseProps} />)

      await vi.advanceTimersByTimeAsync(500)
      await waitFor(() => expect(mockCompileToPdf).toHaveBeenCalled())

      await user.type(screen.getByLabelText("Title"), "B")
      const callsAfterFirst = mockCompileToPdf.mock.calls.length
      await vi.advanceTimersByTimeAsync(500)
      await waitFor(() => expect(mockCompileToPdf.mock.calls.length).toBeGreaterThan(callsAfterFirst))
    } finally {
      vi.useRealTimers()
    }
  })

  it("shows mandatory-field errors inline when enforceMandatory is on", () => {
    seedStore({
      enforceMandatory: true,
      coverPage: { enabled: true, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] },
    })
    render(<DownloadDialog {...baseProps} />)
    expect(screen.getByText("Title is required")).toBeInTheDocument()
    expect(screen.getByText("Author is required")).toBeInTheDocument()
  })

  it("toggles image compression in the store", async () => {
    const user = userEvent.setup()
    render(<DownloadDialog {...baseProps} />)
    await user.click(screen.getAllByRole("switch")[1])
    expect(useDraftStore.getState().pdfOptions.imageCompression?.enabled).toBe(true)
  })

  it("updates the compression level via the slider", () => {
    seedStore({ imageCompression: { enabled: true, level: 70 } })
    render(<DownloadDialog {...baseProps} />)
    fireEvent.change(screen.getByRole("slider"), { target: { value: "85" } })
    expect(useDraftStore.getState().pdfOptions.imageCompression).toEqual({ enabled: true, level: 85 })
  })

  it("downloads and closes when the download button is clicked", async () => {
    const user = userEvent.setup()
    const onDownload = vi.fn()
    const onOpenChange = vi.fn()
    render(<DownloadDialog {...baseProps} onDownload={onDownload} onOpenChange={onOpenChange} />)
    await user.click(screen.getByRole("button", { name: /^download/i }))
    expect(onDownload).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("does not download when disabled", async () => {
    const onDownload = vi.fn()
    render(<DownloadDialog {...baseProps} disabled onDownload={onDownload} />)
    const downloadBtn = screen.getByRole("button", { name: /^download/i })
    expect(downloadBtn).toBeDisabled()
  })

  it("closes via the cancel button", async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    render(<DownloadDialog {...baseProps} onOpenChange={onOpenChange} />)
    await user.click(screen.getByRole("button", { name: /cancel/i }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
